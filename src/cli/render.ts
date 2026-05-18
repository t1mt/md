import { initRenderer } from '@md/core/renderer'
import { generateCSSVariables, processCSS, wrapCSSWithScope } from '@md/core/theme'
import { postProcessHtml, renderMarkdown } from '@md/core/utils'
import { defaultStyleConfig } from '@md/shared/configs/style'
import { baseCSSContent, themeMap } from '@md/shared/configs/theme-css'
import { JSDOM } from 'jsdom'
import { CLI_THEME_OVERRIDES } from './theme-overrides'

setupCliGlobals()

type ThemeName = keyof typeof themeMap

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

function renderFullDocument(markdown: string, html: string, theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  const title = extractTitle(markdown)
  const css = buildThemeCSS(theme, primaryColor, fontSize, fontFamily)

  const documentHtml = `<!DOCTYPE html>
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

  return compactRenderedDocument(documentHtml)
}

export function render(markdown: string, options: RenderOptions = {}): string {
  const {
    theme = `default`,
    primaryColor = defaultStyleConfig.primaryColor,
    fontSize = defaultStyleConfig.fontSize,
    fontFamily = defaultStyleConfig.fontFamily,
    isMacCodeBlock = false,
    isShowLineNumber = false,
    citeStatus = false,
    countStatus = false,
    full = false,
  } = options

  const renderer = initRenderer({
    isMacCodeBlock,
    isShowLineNumber,
    citeStatus,
    countStatus,
  })

  const { html: baseHtml, readingTime } = renderMarkdown(markdown, renderer)
  const html = postProcessHtml(baseHtml, readingTime, renderer)

  if (!full)
    return html

  return renderFullDocument(markdown, html, theme, primaryColor, fontSize, fontFamily)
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
