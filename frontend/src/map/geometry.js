import area from '@turf/area'
import centroid from '@turf/centroid'
import bbox from '@turf/bbox'
import booleanIntersects from '@turf/boolean-intersects'
import booleanWithin from '@turf/boolean-within'

export function rectangleFrom(a, b) {
  const [x0, y0] = a
  const [x1, y1] = b
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

export function polygonFeature(ring, properties = {}) {
  const closed = [...ring]
  const first = closed[0]
  const last = closed[closed.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) closed.push(first)
  return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [closed] } }
}

/** A world-sized polygon with Ghana cut out, used to dim everything outside the country. */
export function outsideMask(ghana) {
  const world = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ]
  const g = ghana.geometry
  const outerRings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0])
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [world, ...outerRings] },
  }
}

export const EMPTY_FC = { type: 'FeatureCollection', features: [] }

/** Plain facts about a drawn area. Nothing here is geological interpretation. */
export function describeArea(feature, ghana) {
  const km2 = area(feature) / 1e6
  const [lng, lat] = centroid(feature).geometry.coordinates
  const box = bbox(feature)
  let position = 'unknown'
  try {
    if (booleanWithin(feature, ghana)) position = 'inside'
    else if (booleanIntersects(feature, ghana)) position = 'partly'
    else position = 'outside'
  } catch {
    position = 'unknown'
  }
  return {
    areaKm2: km2,
    centre: { lng, lat },
    bbox: box,
    vertices: feature.geometry.coordinates[0].length - 1,
    position,
  }
}

export function formatArea(km2) {
  if (km2 >= 100) return `${Math.round(km2).toLocaleString('en-GB')} km²`
  if (km2 >= 1) return `${km2.toFixed(1)} km²`
  return `${Math.round(km2 * 100) / 100} km²`
}

export function formatLat(lat) {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`
}

export function formatLng(lng) {
  return `${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`
}
