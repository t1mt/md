import { initRenderer } from '@md/core/renderer'
import { generateCSSVariables, processCSS, wrapCSSWithScope } from '@md/core/theme'
import { postProcessHtml, renderMarkdown } from '@md/core/utils'
import { defaultStyleConfig } from '@md/shared/configs/style'
import { baseCSSContent, themeMap } from '@md/shared/configs/theme-css'
import { JSDOM } from 'jsdom'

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

  const combined = [variablesCSS, scopedBase, scopedTheme].join(`\n`)
  return normalizeWeChatCSS(processCSS(combined))
}

function renderFullDocument(markdown: string, html: string, theme: ThemeName, primaryColor: string, fontSize: string, fontFamily: string): string {
  const title = extractTitle(markdown)
  const css = buildThemeCSS(theme, primaryColor, fontSize, fontFamily)
  const inlinedHtml = inlineThemeStyles(html, css)

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <div id="output">${inlinedHtml}</div>
</body>
</html>`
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

function inlineThemeStyles(html: string, css: string): string {
  const dom = createDom(html, css)
  const baselineDom = createDom(html)
  const { document } = dom.window
  const output = document.querySelector(`#output`)
  const baselineOutput = baselineDom.window.document.querySelector(`#output`)
  if (!output || !baselineOutput)
    return html

  const propsByElement = collectStyleProperties(dom)
  const elements = [output, ...Array.from(output.querySelectorAll(`*`))]
  const baselineElements = [baselineOutput, ...Array.from(baselineOutput.querySelectorAll(`*`))]

  elements.forEach((element, index) => {
    const baselineElement = baselineElements[index]
    const props = propsByElement.get(element)
    if (!baselineElement || !props?.size)
      return

    const computed = dom.window.getComputedStyle(element)
    const baselineComputed = baselineDom.window.getComputedStyle(baselineElement)

    props.forEach((prop) => {
      const value = computed.getPropertyValue(prop).trim()
      const baselineValue = baselineComputed.getPropertyValue(prop).trim()
      if (!value || value === baselineValue)
        return
      element.setAttribute(`style`, mergeInlineStyle(element.getAttribute(`style`), prop, value))
    })
  })

  output.querySelectorAll(`style`).forEach(node => node.remove())
  return output.innerHTML.trim()
}

function createDom(html: string, css?: string): JSDOM {
  const styleTag = css ? `<style>${css}</style>` : ``
  return new JSDOM(`<!DOCTYPE html><html><head>${styleTag}</head><body><div id="output">${html}</div></body></html>`)
}

function collectStyleProperties(dom: JSDOM): Map<Element, Set<string>> {
  const propsByElement = new Map<Element, Set<string>>()
  const { document, CSSRule } = dom.window

  const collectRules = (rules: CSSRuleList) => {
    Array.from(rules).forEach((rule) => {
      if (rule.type === CSSRule.STYLE_RULE) {
        addStyleRuleProperties(document, rule as CSSStyleRule, propsByElement)
        return
      }

      if (`cssRules` in rule && (rule as CSSMediaRule).cssRules)
        collectRules((rule as CSSMediaRule).cssRules)
    })
  }

  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      collectRules(sheet.cssRules)
    }
    catch {}
  })

  return propsByElement
}

function addStyleRuleProperties(document: Document, rule: CSSStyleRule, propsByElement: Map<Element, Set<string>>) {
  if (!rule.selectorText || rule.selectorText.includes(`::`))
    return

  let elements: NodeListOf<Element>
  try {
    elements = document.querySelectorAll(rule.selectorText)
  }
  catch {
    return
  }

  const props = Array.from(rule.style)
  if (!props.length)
    return

  elements.forEach((element) => {
    const existing = propsByElement.get(element) ?? new Set<string>()
    props.forEach(prop => existing.add(prop))
    propsByElement.set(element, existing)
  })
}

function mergeInlineStyle(existing: string | null, prop: string, value: string): string {
  const pairs = new Map<string, string>()
  for (const segment of (existing ?? ``).split(`;`)) {
    const idx = segment.indexOf(`:`)
    if (idx === -1)
      continue
    const key = segment.slice(0, idx).trim()
    const val = segment.slice(idx + 1).trim()
    if (key && val)
      pairs.set(key, val)
  }
  pairs.set(prop, value)
  return Array.from(pairs.entries()).map(([key, val]) => `${key}: ${val}`).join(`; `)
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value))
}
