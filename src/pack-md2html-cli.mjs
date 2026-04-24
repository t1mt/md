import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, `..`)
const cliDist = path.join(root, `dist/md2html.mjs`)
const deliveryDir = path.join(root, `dist`)
const pkgDir = path.join(root, `src`)
const pkgBin = path.join(pkgDir, `md2html.mjs`)

function run(cmd, args, cwd = root) {
  const env = {
    ...process.env,
    npm_config_cache: path.join(root, `.npm-cache`),
  }
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: `inherit`,
    shell: process.platform === `win32`,
    env,
  })
  if (result.status !== 0)
    process.exit(result.status ?? 1)
}

run(process.execPath, [path.join(root, `src/cli/build.mjs`)])

if (!existsSync(cliDist)) {
  console.error(`Missing CLI artifact: ${cliDist}`)
  process.exit(1)
}

if (!existsSync(path.join(pkgDir, `package.json`))) {
  console.error(`Missing package manifest: ${path.join(pkgDir, `package.json`)}`)
  process.exit(1)
}

mkdirSync(pkgDir, { recursive: true })
mkdirSync(deliveryDir, { recursive: true })
copyFileSync(cliDist, pkgBin)
chmodSync(pkgBin, 0o755)

run(`npm`, [`pack`], pkgDir)

const pkg = JSON.parse(readFileSync(path.join(pkgDir, `package.json`), `utf-8`))
const tarName = `${pkg.name.replace(`@`, ``).replace(`/`, `-`)}-${pkg.version}.tgz`
const tarInPkgDir = path.join(pkgDir, tarName)
const tarInDistDir = path.join(deliveryDir, tarName)

if (existsSync(tarInDistDir))
  rmSync(tarInDistDir, { force: true })

renameSync(tarInPkgDir, tarInDistDir)

console.log(`\nPacked: ${tarInDistDir}`)
