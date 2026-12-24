// MapLibre GL JS 6 runs its map processing in a worker file that ships next to the library. Bundlers and the Vite
// dev server do not publish that file, so we copy it into public/ and point MapLibre at it (see MapView.jsx).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const from = resolve(root, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs')
const to = resolve(root, 'public/maplibre-gl-worker.mjs')

if (!existsSync(from)) {
  console.warn('copy-worker: maplibre-gl is not installed yet, skipping')
} else {
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
  console.log('copy-worker: public/maplibre-gl-worker.mjs updated')
}