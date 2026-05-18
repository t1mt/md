import { initRenderer } from '@md/core/renderer'
import { generateCSSVariables, processCSS, wrapCSSWithScope } from '@md/core/theme'
import { postProcessHtml, renderMarkdown } from '@md/core/utils'
import { defaultStyleConfig } from '@md/shared/configs/style'
import { baseCSSContent, themeMap } from '@md/shared/configs/theme-css'
import { JSDOM } from 'jsdom'
import { CLI_THEME_OVERRIDES } from './theme-overrides'

setupCliGlobals()

type ThemeName = keyof typeof themeMap
const CLASSIC_BLUE = `#0F4C81`
const CLI_THEME_PRIMARY_COLORS: Partial<Record<ThemeName, string>> = {
  default: CLASSIC_BLUE,
  grace: CLASSIC_BLUE,
}

const WECHAT_COLOR_REPLACEMENTS = [
  [/hsl\(var\(--foreground\)\)/g, `#3f3f3f`],
  [/var\(--blockquote-background\)/g, `#f7f7f7`],
] as const

export interface RenderOptions {
  theme?: ThemeName
  primaryColor?: string
  fontSize?: string
  fontFamily?: string
  isMacCodeBlock?: boolean
  isShowLineNumber?: boolean
  citeStatus?: boolean
  countStatus?: boolean
  full?: boolean
  wechat?: boolean
}

function setupCliGlobals() {
  if (typeof globalThis.window === `undefined`)
  ;(globalThis as any).window = globalThis

  if ((globalThis as any).MathJax) {
    return
  }(globalThis as any).MathJax = {
    texReset() {},
    tex2svg(text: string) {
      const svg = {
        style: {} as Record<string, any>,
        outerHTML: `<svg xmlns="http://www.w3.org/2000/svg"><text>${text}</text></svg>`,
        getAttribute() { return `` },
        removeAttribute() {},
        get firstChild() { return svg },
      }
      return svg
    },
  }
}

function buildThemeCSS(theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  const variablesCSS = generateCSSVariables({
    primaryColor,
    fontFamily,
    fontSize,
  })

  const themeCSS = themeMap[theme] || themeMap.default
  const scopedBase = wrapCSSWithScope(baseCSSContent)
  const scopedTheme = wrapCSSWithScope(themeCSS)

  const overrideCSS = CLI_THEME_OVERRIDES[theme] ?? ``
  const scopedOverride = overrideCSS ? wrapCSSWithScope(overrideCSS) : ``
  const combined = [variablesCSS, scopedBase, scopedTheme, scopedOverride].filter(Boolean).join(`\n`)
  return normalizeWeChatCSS(processCSS(combined))
}

function resolvePrimaryColor(theme: ThemeName, primaryColor?: string) {
  if (primaryColor && primaryColor !== defaultStyleConfig.primaryColor)
    return primaryColor

  return CLI_THEME_PRIMARY_COLORS[theme] ?? primaryColor ?? defaultStyleConfig.primaryColor
}

function renderDocumentShell(markdown: string, html: string, theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  const title = extractTitle(markdown)
  const css = buildThemeCSS(theme, primaryColor, fontSize, fontFamily)

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>${css}</style>
</head>
<body>
  <div id="output">${html}</div>
</body>
</html>`
}

function renderFullDocument(markdown: string, html: string, theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  return compactRenderedDocument(renderDocumentShell(markdown, html, theme, primaryColor, fontSize, fontFamily))
}

function renderWeChatFragment(markdown: string, html: string, theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  const title = extractTitle(markdown)
  const dom = new JSDOM(renderDocumentShell(markdown, html, theme, primaryColor, fontSize, fontFamily), {
    pretendToBeVisual: true,
  })
  const { document } = dom.window
  const head = document.querySelector(`head`)
  const output = document.querySelector(`#output`)
  if (!head || !output)
    return html

  moveEmbeddedStylesToHead(document, head, output)
  inlineStylesForWeChat(dom.window, output)
  enforceWeChatThemeAccents(output, primaryColor)
  stripWeChatOnlyAttributes(output)
  return `<title>${escapeHtml(title)}</title>${output.outerHTML}`
}

export function render(markdown: string, options: RenderOptions = {}): string {
  const {
    theme = `default`,
    primaryColor,
    fontSize = defaultStyleConfig.fontSize,
    fontFamily = defaultStyleConfig.fontFamily,
    isMacCodeBlock = false,
    isShowLineNumber = false,
    citeStatus = false,
    countStatus = false,
    full = false,
    wechat = false,
  } = options

  const renderer = initRenderer({
    isMacCodeBlock,
    isShowLineNumber,
    citeStatus,
    countStatus,
  })

  const { html: baseHtml, readingTime } = renderMarkdown(markdown, renderer)
  const html = postProcessHtml(baseHtml, readingTime, renderer)
  const resolvedPrimaryColor = resolvePrimaryColor(theme, primaryColor)

  if (wechat)
    return renderWeChatFragment(markdown, html, theme, resolvedPrimaryColor, fontSize, fontFamily)

  if (!full)
    return html

  return renderFullDocument(markdown, html, theme, resolvedPrimaryColor, fontSize, fontFamily)
}

function extractTitle(markdown: string): string {
  const match = markdown.match(/^#\s+(.+)/m)
  return match ? match[1].trim() : `Untitled`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, `&amp;`)
    .replace(/</g, `&lt;`)
    .replace(/>/g, `&gt;`)
    .replace(/"/g, `&quot;`)
}

function normalizeWeChatCSS(css: string): string {
  const normalized = WECHAT_COLOR_REPLACEMENTS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    css,
  )

  return normalized.replace(
    /color-mix\(in srgb,\s*(#[0-9a-fA-F]{3,8})\s+([\d.]+)%\s*,\s*transparent\)/g,
    (_, color: string, percent: string) => hexToRgba(color, Number(percent) / 100),
  )
}

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace(/^#/, ``)
  const expanded = normalized.length === 3
    ? normalized.split(``).map(ch => ch + ch).join(``)
    : normalized.slice(0, 6)

  const r = Number.parseInt(expanded.slice(0, 2), 16)
  const g = Number.parseInt(expanded.slice(2, 4), 16)
  const b = Number.parseInt(expanded.slice(4, 6), 16)

  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha)})`
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value))
}

interface InlineRule {
  important: boolean
  order: number
  property: string
  specificity: number
  value: string
}

// Only inline nodes that materially affect WeChat rendering. Let inherited
// typography flow through the root container instead of bloating every child.
const WECHAT_INLINE_SELECTOR = [
  `section`,
  `h1`,
  `h2`,
  `h3`,
  `h4`,
  `h5`,
  `h6`,
  `p`,
  `strong`,
  `blockquote`,
  `ul`,
  `ol`,
  `li`,
  `table`,
  `thead`,
  `tbody`,
  `tr`,
  `td`,
  `th`,
  `pre`,
  `code`,
  `img`,
  `figcaption`,
  `hr`,
  `a`,
  `em`,
  `.markdown-alert`,
  `[class^="alert-title-"]`,
  `[class*=" alert-title-"]`,
  `[class^="alert-icon-"]`,
  `[class*=" alert-icon-"]`,
  `.hljs`,
  `.code__pre`,
  `.mac-sign`,
  `.preview-table`,
  `.preview-wrapper`,
].join(`,`)

// Some renderer fragments still emit inline style attributes. When the same
// declaration repeats, rewrite those nodes to a shared class rule in <head>.
function extractSharedInlineStyles(output: Element): string {
  const styleGroups = new Map<string, Element[]>()
  const styledElements = [output, ...Array.from(output.querySelectorAll(`[style]`))]

  styledElements.forEach((element) => {
    const style = element.getAttribute(`style`)
    if (!style)
      return

    const normalizedStyle = normalizeInlineStyle(style)
    if (!normalizedStyle) {
      element.removeAttribute(`style`)
      return
    }

    element.setAttribute(`style`, normalizedStyle)
    const group = styleGroups.get(normalizedStyle) ?? []
    group.push(element)
    styleGroups.set(normalizedStyle, group)
  })

  const rules: string[] = []
  let classIndex = 0

  for (const [style, elements] of styleGroups.entries()) {
    if (elements.length < 2)
      continue

    const className = `md2html-s${++classIndex}`
    rules.push(`.${className}{${style}}`)
    elements.forEach((element) => {
      appendClassName(element, className)
      element.removeAttribute(`style`)
    })
  }

  return rules.join(``)
}

function normalizeInlineStyle(style: string): string {
  const pairs = new Map<string, string>()
  for (const segment of style.split(`;`)) {
    const idx = segment.indexOf(`:`)
    if (idx === -1)
      continue

    const key = segment.slice(0, idx).trim()
    const value = segment.slice(idx + 1).trim()
    if (key && value)
      pairs.set(key, value)
  }

  return Array.from(pairs.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value}`)
    .join(`;`)
}

function appendClassName(element: Element, className: string) {
  const existing = element.getAttribute(`class`)
  element.setAttribute(`class`, existing ? `${existing} ${className}` : className)
}

// WeChat keeps inline style far more reliably than <style>. Apply the final
// rule cascade directly onto each matched element and then drop selector-based CSS.
function inlineStylesForWeChat(window: Window, output: Element) {
  const { document } = window
  const collected = new Map<Element, Map<string, InlineRule>>()
  let order = 0

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    }
    catch {
      continue
    }

    order = collectInlineRules(document, output, rules, collected, order)
  }

  for (const element of [output, ...Array.from(output.querySelectorAll(`*`))]) {
    if (element.tagName.toLowerCase() === `style`)
      continue

    if (!shouldInlineForWeChat(element, output))
      continue

    const generated = serializeInlineRules(collected.get(element))
    const existing = element.getAttribute(`style`)?.trim()
    const merged = [generated, existing].filter(Boolean).join(`;`)

    if (merged)
      element.setAttribute(`style`, merged)
    else
      element.removeAttribute(`style`)
  }
}

function stripWeChatOnlyAttributes(output: Element) {
  output.querySelectorAll(`style`).forEach(node => node.remove())

  for (const element of [output, ...Array.from(output.querySelectorAll(`*`))]) {
    element.removeAttribute(`class`)
    element.removeAttribute(`data-heading`)
    element.removeAttribute(`id`)
  }
}

function enforceWeChatThemeAccents(output: Element, primaryColor: string) {
  const accented = output.querySelectorAll(`h1, h2, h3, h4, h5, h6, strong`)
  accented.forEach((element) => {
    const merged = normalizeInlineStyle(`${element.getAttribute(`style`) ?? ``};color:${primaryColor}`)
    if (merged)
      element.setAttribute(`style`, merged)
  })
}

function collectInlineRules(
  document: Document,
  output: Element,
  rules: CSSRuleList,
  collected: Map<Element, Map<string, InlineRule>>,
  order: number,
) {
  for (const rule of Array.from(rules)) {
    if (rule.type === 4 || rule.type === 12)
      order = collectInlineRules(document, output, (rule as CSSMediaRule).cssRules, collected, order)

    if (rule.type !== 1)
      continue

    const styleRule = rule as CSSStyleRule
    const selectors = styleRule.selectorText.split(`,`).map(selector => selector.trim()).filter(Boolean)

    for (const selector of selectors) {
      if (selector.includes(`::`) || selector.includes(`:before`) || selector.includes(`:after`))
        continue

      let matched: NodeListOf<Element>
      try {
        matched = document.querySelectorAll(selector)
      }
      catch {
        continue
      }

      const specificity = calculateSpecificity(selector)
      for (const element of Array.from(matched)) {
        if (element !== output && !output.contains(element))
          continue

        if (!shouldInlineForWeChat(element, output))
          continue

        const styleMap = collected.get(element) ?? new Map<string, InlineRule>()

        for (const property of getExplicitRuleProperties(styleRule.style)) {
          const value = styleRule.style.getPropertyValue(property).trim()
          if (!value)
            continue

          const nextRule: InlineRule = {
            property,
            value,
            important: styleRule.style.getPropertyPriority(property) === `important`,
            specificity,
            order,
          }

          const previous = styleMap.get(property)
          if (!previous || shouldOverrideInlineRule(previous, nextRule))
            styleMap.set(property, nextRule)
        }

        collected.set(element, styleMap)
      }
    }

    order++
  }

  return order
}

function shouldOverrideInlineRule(previous: InlineRule, next: InlineRule) {
  if (previous.important !== next.important)
    return next.important

  if (previous.specificity !== next.specificity)
    return next.specificity > previous.specificity

  return next.order >= previous.order
}

function serializeInlineRules(rules?: Map<string, InlineRule>) {
  if (!rules || rules.size === 0)
    return ``

  return Array.from(rules.values())
    .sort((a, b) => a.order - b.order)
    .map(rule => `${rule.property}:${rule.value}${rule.important ? ` !important` : ``}`)
    .join(`;`)
}

function getExplicitRuleProperties(style: CSSStyleDeclaration) {
  const properties = Array.from(style)
  const present = new Set(properties)
  return properties.filter(property => !isRedundantLonghandProperty(property, present))
}

function isRedundantLonghandProperty(property: string, present: Set<string>) {
  if (present.has(`margin`) && property.startsWith(`margin-`))
    return true

  if (present.has(`padding`) && property.startsWith(`padding-`))
    return true

  if (present.has(`background`) && property.startsWith(`background-`))
    return true

  if (present.has(`border`) && property.startsWith(`border-`))
    return true

  const borderSides = [`top`, `right`, `bottom`, `left`] as const
  for (const side of borderSides) {
    if (present.has(`border-${side}`) && property.startsWith(`border-${side}-`))
      return true
  }

  return false
}

function calculateSpecificity(selector: string) {
  const cleaned = selector
    .replace(/:not\(([^)]*)\)/g, ` $1 `)
    .replace(/::?[a-z-]+(\([^)]*\))?/gi, ` `)

  const idCount = (cleaned.match(/#[\w-]+/g) || []).length
  const classCount = (cleaned.match(/\.[\w-]+/g) || []).length
    + (cleaned.match(/\[[^\]]+\]/g) || []).length
  const elementCount = (cleaned.match(/(^|[\s>+~])([a-z][\w-]*)/gi) || []).length

  return idCount * 100 + classCount * 10 + elementCount
}

function shouldInlineForWeChat(element: Element, output: Element) {
  if (element === output)
    return true

  if (element.hasAttribute(`style`))
    return true

  return element.matches(WECHAT_INLINE_SELECTOR)
}

// Core post-processing may still inject body-level <style> tags and repeated
// inline styles. Hoist those styles into <head> and dedupe repeated inline
// declarations into shared classes to keep the exported file small.
function compactRenderedDocument(html: string): string {
  const dom = new JSDOM(html)
  const { document } = dom.window
  const head = document.querySelector(`head`)
  const output = document.querySelector(`#output`)
  if (!head || !output)
    return html

  moveEmbeddedStylesToHead(document, head, output)
  mergeHeadStyles(document, head)
  const sharedCss = extractSharedInlineStyles(output)
  if (sharedCss) {
    const style = document.createElement(`style`)
    style.textContent = sharedCss
    head.appendChild(style)
  }

  return dom.serialize()
}

// postProcessHtml may append local <style> tags next to generated content.
// Hoist them into <head> so the body stays copy/paste friendly for WeChat.
function moveEmbeddedStylesToHead(document: Document, head: Element, output: Element) {
  const styleNodes = Array.from(output.querySelectorAll(`style`))
  const existing = new Set(
    Array.from(head.querySelectorAll(`style`))
      .map(node => node.textContent?.trim())
      .filter((text): text is string => Boolean(text)),
  )

  for (const node of styleNodes) {
    const text = node.textContent?.trim()
    node.remove()
    if (!text || existing.has(text))
      continue

    const style = document.createElement(`style`)
    style.textContent = text
    head.appendChild(style)
    existing.add(text)
  }
}

function mergeHeadStyles(document: Document, head: Element) {
  const styleNodes = Array.from(head.querySelectorAll(`style`))
  if (styleNodes.length <= 1)
    return

  const merged = styleNodes
    .map(node => node.textContent?.trim())
    .filter((text): text is string => Boolean(text))
    .join(`\n`)

  styleNodes.forEach(node => node.remove())

  if (!merged)
    return

  const style = document.createElement(`style`)
  style.textContent = merged
  head.appendChild(style)
}
