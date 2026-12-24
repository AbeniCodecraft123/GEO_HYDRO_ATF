/**
 * Background maps. These are third-party tile services, each with its own usage terms.
 * Fine for development and a demo. Before wider public use, check each provider's policy or switch to a
 * paid or self-hosted tile source. (Carto's free basemaps now need an API key, so they are not used.)
 *
 * "Light" is the OpenStreetMap tiles with the colour turned down by half, so data layers stand out.
 */
const SOURCES = {
  osm: {
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 19,
    attribution: '© OpenStreetMap contributors',
  },
  esri: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    maxzoom: 18,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  },
  topo: {
    tiles: [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 17,
    attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
  },
}

export const BASEMAPS = [
  {
    id: 'light',
    label: 'Light',
    source: 'osm',
    paint: { 'raster-saturation': -0.5, 'raster-contrast': -0.1, 'raster-brightness-min': 0.15 },
  },
  { id: 'streets', label: 'Streets', source: 'osm' },
  { id: 'satellite', label: 'Satellite', source: 'esri' },
  { id: 'topo', label: 'Topo', source: 'topo' },
  { id: 'none', label: 'None', source: null },
]

export const TERRAIN_TILES = {
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  attribution: 'Terrain: Mapzen and AWS Terrain Tiles (SRTM and other public sources)',
}

/** Map style with every basemap loaded but only the chosen one visible. */
export function buildBaseStyle(activeId) {
  const sources = {}
  const layers = [{ id: 'background', type: 'background', paint: { 'background-color': '#e8edef' } }]
  for (const [key, src] of Object.entries(SOURCES)) {
    sources[`src-${key}`] = { type: 'raster', ...src }
  }
  for (const b of BASEMAPS) {
    if (!b.source) continue
    layers.push({
      id: `bm-${b.id}`,
      type: 'raster',
      source: `src-${b.source}`,
      paint: b.paint || {},
      layout: { visibility: b.id === activeId ? 'visible' : 'none' },
    })
  }
  return { version: 8, sources, layers }
}