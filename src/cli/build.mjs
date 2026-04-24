import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { chmod, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, `../..`)

/** Vite `?raw` import → plain text */
const rawCssPlugin = {
  name: `raw-css`,
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (args) => {
      const cleaned = args.path.replace(/\?raw$/, ``)
      return {
        path: path.resolve(args.resolveDir, cleaned),
        namespace: `raw-css`,
      }
    })
    build.onLoad({ filter: /.*/, namespace: `raw-css` }, async (args) => {
      const css = await readFile(args.path, `utf-8`)
      return { contents: `export default ${JSON.stringify(css)}`, loader: `js` }
    })
  },
}

/** Resolve `@md/*` workspace imports to source files */
const workspacePlugin = {
  name: `workspace`,
  setup(build) {
    const pkgMap = {
      '@md/core': path.join(root, `packages/core`),
      '@md/shared': path.join(root, `packages/shared`),
    }

    build.onResolve({ filter: /^@md\// }, (args) => {
      for (const [pkg, pkgRoot] of Object.entries(pkgMap)) {
        if (!args.path.startsWith(pkg))
          continue

        const sub = args.path.slice(pkg.length)
        if (!sub || sub === `/`)
          return { path: path.join(pkgRoot, `src/index.ts`) }

        const subPath = sub.slice(1)
        const candidates = [
          path.join(pkgRoot, `src/${subPath}/index.ts`),
          path.join(pkgRoot, `src/${subPath}.ts`),
        ]

        for (const c of candidates) {
          try {
            statSync(c)
            return { path: c }
          }
          catch {}
        }
      }
    })
  },
}

/**
 * Fix bundling issues where libraries read files via __dirname or createRequire
 * at runtime. We inline those assets so the single-file bundle is self-contained.
 */
const inlineAssetsPlugin = {
  name: `inline-assets`,
  setup(build) {
    const normalizePath = p => p.replace(/\\/g, `/`)
    const endsWithPath = (filePath, suffix) => normalizePath(filePath).endsWith(suffix)

    // jsdom: inline default-stylesheet.css (read via fs.readFileSync + __dirname)
    const computedStylePath = path.join(root, `node_modules/jsdom/lib/jsdom/living/css/helpers/computed-style.js`)
    const defaultCssPath = path.join(root, `node_modules/jsdom/lib/jsdom/browser/default-stylesheet.css`)

    build.onLoad({ filter: /computed-style\.js$/ }, (args) => {
      if (args.path !== computedStylePath)
        return
      let contents = readFileSync(args.path, `utf-8`)
      const css = readFileSync(defaultCssPath, `utf-8`)
      contents = contents.replace(
        /const defaultStyleSheet = fs\.readFileSync\([^)]+\)[^;]*;/,
        `const defaultStyleSheet = ${JSON.stringify(css)};`,
      )
      return { contents, loader: `js`, resolveDir: path.dirname(args.path) }
    })

    // css-tree: inline patch.json (loaded via createRequire + import.meta.url)
    const dataPatchSuffix = `/css-tree/lib/data-patch.js`

    build.onLoad({ filter: /data-patch\.js$/ }, (args) => {
      if (!endsWithPath(args.path, dataPatchSuffix))
        return
      const jsonPath = path.join(root, `node_modules/css-tree/data/patch.json`)
      const json = readFileSync(jsonPath, `utf-8`)
      return {
        contents: `export default ${json};`,
        loader: `js`,
      }
    })

    // jsdom: stub xhr-sync-worker.js require.resolve (not needed for sanitization)
    const xhrImplPath = path.join(root, `node_modules/jsdom/lib/jsdom/living/xhr/XMLHttpRequest-impl.js`)

    build.onLoad({ filter: /XMLHttpRequest-impl\.js$/ }, (args) => {
      if (args.path !== xhrImplPath)
        return
      let contents = readFileSync(args.path, `utf-8`)
      contents = contents.replace(
        /const syncWorkerFile = require\.resolve\([^)]+\);/,
        `const syncWorkerFile = "";`,
      )
      return { contents, loader: `js`, resolveDir: path.dirname(args.path) }
    })
  },
}

const esmBanner = `#!/usr/bin/env node
import { createRequire as __createRequire } from 'node:module';
import { fileURLToPath as __fileURLToPath } from 'node:url';
import { dirname as __dirname_fn } from 'node:path';
const require = __createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __dirname_fn(__filename);`

await esbuild.build({
  entryPoints: [path.join(root, `src/cli/index.ts`)],
  outfile: path.join(root, `dist/md2html.mjs`),
  bundle: true,
  platform: `node`,
  target: `node22`,
  format: `esm`,
  banner: { js: esmBanner },
  external: [`mermaid`, `@antv/infographic`],
  plugins: [rawCssPlugin, workspacePlugin, inlineAssetsPlugin],
  logLevel: `info`,
  define: {
    'process.env.NODE_ENV': `"production"`,
  },
})

const outputPath = path.join(root, `dist/md2html.mjs`)
const mdnAtrules = readFileSync(path.join(root, `node_modules/mdn-data/css/at-rules.json`), `utf-8`)
const mdnProperties = readFileSync(path.join(root, `node_modules/mdn-data/css/properties.json`), `utf-8`)
const mdnSyntaxes = readFileSync(path.join(root, `node_modules/mdn-data/css/syntaxes.json`), `utf-8`)
const cssTreePkg = JSON.parse(readFileSync(path.join(root, `node_modules/css-tree/package.json`), `utf-8`))
const cssTreeVersion = JSON.stringify(cssTreePkg.version)

let bundled = readFileSync(outputPath, `utf-8`)
bundled = bundled.replace(
  /mdnAtrules\s*=\s*require2\("mdn-data\/css\/at-rules\.json"\);/g,
  () => `mdnAtrules = ${mdnAtrules};`,
)
bundled = bundled.replace(
  /mdnProperties\s*=\s*require2\("mdn-data\/css\/properties\.json"\);/g,
  () => `mdnProperties = ${mdnProperties};`,
)
bundled = bundled.replace(
  /mdnSyntaxes\s*=\s*require2\("mdn-data\/css\/syntaxes\.json"\);/g,
  () => `mdnSyntaxes = ${mdnSyntaxes};`,
)
bundled = bundled.replace(
  /\(\{\s*version\s*\}\s*=\s*require\d*\(["']\.\.\/package\.json["']\)\);/g,
  () => `({ version } = { version: ${cssTreeVersion} });`,
)
writeFileSync(outputPath, bundled, `utf-8`)

await chmod(outputPath, 0o755)
console.log(`\n✓ dist/md2html.mjs`)
