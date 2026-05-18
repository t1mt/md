import { readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { render } from './render'

const VERSION = `2.1.0`

const HELP = `
Usage: md2html [options] [file]

Convert Markdown to styled HTML.

Arguments:
  file                 Input markdown file (reads stdin if omitted)

Options:
  -o, --output FILE    Write output to FILE (stdout if omitted)
  -t, --theme NAME     Theme: default, grace, simple (default: "default")
  --full               Output a complete HTML5 document for browsers
  --wechat             Output a WeChat-friendly HTML fragment with inline styles
  --mac-code           Enable macOS-style code block headers
  --line-numbers       Show line numbers in code blocks
  --cite               Convert links to citation footnotes
  --count              Prepend reading time estimate
  -h, --help           Show this help
  -v, --version        Show version

Examples:
  md2html README.md
  md2html --full --theme grace -o output.html README.md
  cat article.md | md2html --wechat > output.html
`.trim()

interface Args {
  file?: string
  output?: string
  theme: 'default' | 'grace' | 'simple'
  full: boolean
  wechat: boolean
  macCode: boolean
  lineNumbers: boolean
  cite: boolean
  count: boolean
}

const DEFAULT_ARGS: Args = {
  theme: `default`,
  full: false,
  wechat: false,
  macCode: false,
  lineNumbers: false,
  cite: false,
  count: false,
}

function exitWithError(message: string): never {
  console.error(message)
  process.exit(1)
}

function parseTheme(theme?: string): Args[`theme`] {
  if (theme === `default` || theme === `grace` || theme === `simple`)
    return theme

  exitWithError(`Unknown theme: ${theme}. Available: default, grace, simple`)
}

function parseArgs(argv: string[]): Args {
  const args: Args = { ...DEFAULT_ARGS }
  const rest = argv.slice(2)

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]

    switch (arg) {
      case `-h`:
      case `--help`:
        console.log(HELP)
        process.exit(0)
        break
      case `-v`:
      case `--version`:
        console.log(VERSION)
        process.exit(0)
        break
      case `-o`:
      case `--output`:
        args.output = rest[++i]
        break
      case `-t`:
      case `--theme`:
        args.theme = parseTheme(rest[++i])
        break
      case `--full`:
        args.full = true
        break
      case `--wechat`:
        args.wechat = true
        break
      case `--mac-code`:
        args.macCode = true
        break
      case `--line-numbers`:
        args.lineNumbers = true
        break
      case `--cite`:
        args.cite = true
        break
      case `--count`:
        args.count = true
        break
      default:
        if (!arg.startsWith(`-`)) {
          args.file = arg
          break
        }
        exitWithError(`Unknown option: ${arg}`)
    }
  }

  return args
}

function readStdin(): string {
  return readFileSync(0, `utf-8`)
}

function main() {
  const args = parseArgs(process.argv)
  const markdown = readInput(args.file)

  if (markdown === null) {
    console.log(HELP)
    process.exit(0)
  }

  const html = render(markdown, {
    theme: args.theme,
    full: args.full,
    wechat: args.wechat,
    isMacCodeBlock: args.macCode,
    isShowLineNumber: args.lineNumbers,
    citeStatus: args.cite,
    countStatus: args.count,
  })

  writeOutput(html, args.output)
}

function readInput(file?: string): string | null {
  if (file) {
    try {
      return readFileSync(file, `utf-8`)
    }
    catch (err: any) {
      exitWithError(`Error reading file: ${err.message}`)
    }
  }

  return process.stdin.isTTY ? null : readStdin()
}

function writeOutput(html: string, output?: string) {
  if (!output) {
    process.stdout.write(html)
    return
  }

  writeFileSync(output, html, `utf-8`)
  console.error(`Written to ${output}`)
}

main()
