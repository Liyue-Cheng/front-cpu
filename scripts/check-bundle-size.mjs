import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const scriptPath = fileURLToPath(import.meta.url)
const repoRoot = path.resolve(path.dirname(scriptPath), '..')
const distDir = path.resolve(repoRoot, 'dist-bundle')

const entries = [
  { name: 'core', entry: path.resolve(repoRoot, 'src', 'index.ts') },
  { name: 'debug', entry: path.resolve(repoRoot, 'src', 'debug.ts') },
]

fs.mkdirSync(distDir, { recursive: true })

const buildResults = []

for (const { name, entry } of entries) {
  const outfile = path.resolve(distDir, `${name}.esm.js`)
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    minify: true,
    treeShaking: true,
    platform: 'browser',
    target: 'es2020',
  })
  buildResults.push({ name, outfile })
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  return `${kb.toFixed(2)} KB`
}

console.log('CPU Pipeline bundle size (esbuild, minified):')
for (const { name, outfile } of buildResults) {
  const raw = fs.readFileSync(outfile)
  const rawSize = raw.byteLength
  const gzipSize = gzipSync(raw).byteLength
  console.log(
    `- ${name}: raw ${formatBytes(rawSize)}, gzip ${formatBytes(gzipSize)} (${path.relative(
      repoRoot,
      outfile
    )})`
  )
}

