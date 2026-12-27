import { useEffect, useRef, useState, useCallback } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { API_BASE_URL, GHANA_BBOX, MAX_BOUNDS } from '../config.js'
import { CRITERIA } from '../data/criteria.js'
import { BASEMAPS, TERRAIN_TILES, buildBaseStyle } from '../map/basemaps.js'
import {
  EMPTY_FC,
  formatLat,
  formatLng,
  outsideMask,
  polygonFeature,
  rectangleFrom,
} from '../map/geometry.js'

// MapLibre 6 needs to be told where its worker file is (see scripts/copy-worker.mjs)
maplibregl.setWorkerUrl(new URL(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`, window.location.origin).href)

const INK = '#172230'
const AMBER = '#c98a00'

const absolute = (url) => (url && url.startsWith('/') ? `${API_BASE_URL}${url}` : url)

/** Layers whose tile URL contains {weights} are redrawn with the current criterion weights. */
const withWeights = (url, weights) =>
  url.replace('{weights}', CRITERIA.map((c) => Math.round(weights?.[c.id] ?? 0)).join(','))
const tileUrls = (spec, weights) => spec.tiles.map((t) => absolute(withWeights(t, weights)))

/** Paint property that controls "opacity" for each kind of layer we add. */
const OPACITY_PROPS = {
  raster: ['raster-opacity'],
  fill: ['fill-opacity'],
  line: ['line-opacity'],
  circle: ['circle-opacity', 'circle-stroke-opacity'],
}

/** Data-driven fill colour, for example by rock class. Matching ignores upper/lower case. */
function colorExpression({ property, colors, fallback }) {
  const expr = ['match', ['downcase', ['to-string', ['get', property]]]]
  for (const [value, color] of Object.entries(colors)) expr.push(value.toLowerCase(), color)
  expr.push(fallback || '#cfd6db')
  return expr
}

function addDatasetLayers(map, ds, weights) {
  const spec = ds.layerSpec
  const srcId = `ds-${ds.id}`
  const before = map.getLayer('aoi-fill') ? 'aoi-fill' : undefined
  const ids = []

  if (spec.type === 'raster') {
    map.addSource(srcId, {
      type: 'raster',
      tiles: tileUrls(spec, weights),
      tileSize: spec.tileSize || 256,
      minzoom: spec.minzoom,
      maxzoom: spec.maxzoom,
      attribution: spec.attribution || '',
    })
    map.addLayer({ id: srcId, type: 'raster', source: srcId, layout: { visibility: 'none' } }, before)
    ids.push(srcId)
  } else if (spec.type === 'geojson' || spec.type === 'vector') {
    if (spec.type === 'geojson') {
      map.addSource(srcId, {
        type: 'geojson',
        data: absolute(spec.url) || spec.data,
        attribution: spec.attribution || '',
      })
    } else {
      map.addSource(srcId, {
        type: 'vector',
        tiles: spec.tiles.map(absolute),
        minzoom: spec.minzoom,
        maxzoom: spec.maxzoom,
        attribution: spec.attribution || '',
      })
    }
    const sourceLayer = spec.type === 'vector' ? { 'source-layer': spec.sourceLayer } : {}
    const color = spec.color || '#2b6a8a'
    if (spec.geometry === 'polygon') {
      map.addLayer(
        { id: `${srcId}-fill`, type: 'fill', source: srcId, ...sourceLayer, layout: { visibility: 'none' }, paint: { 'fill-color': spec.colorBy ? colorExpression(spec.colorBy) : color, 'fill-opacity': 0.5 } },
        before,
      )
      map.addLayer(
        { id: `${srcId}-line`, type: 'line', source: srcId, ...sourceLayer, layout: { visibility: 'none' }, paint: { 'line-color': INK, 'line-width': 0.6, 'line-opacity': 0.6 } },
        before,
      )
      ids.push(`${srcId}-fill`, `${srcId}-line`)
    } else if (spec.geometry === 'line') {
      map.addLayer(
        { id: `${srcId}-line`, type: 'line', source: srcId, ...sourceLayer, layout: { visibility: 'none' }, paint: { 'line-color': color, 'line-width': 1.4, 'line-opacity': 0.8 } },
        before,
      )
      ids.push(`${srcId}-line`)
    } else {
      map.addLayer(
        { id: `${srcId}-pt`, type: 'circle', source: srcId, ...sourceLayer, layout: { visibility: 'none' }, paint: { 'circle-color': color, 'circle-radius': 4, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1, 'circle-opacity': 0.9, 'circle-stroke-opacity': 0.9 } },
        before,
      )
      ids.push(`${srcId}-pt`)
    }
  }
  return ids
}

function applyLayerState(map, ids, visible, opacity) {
  for (const id of ids) {
    if (!map.getLayer(id)) continue
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
    const type = map.getLayer(id).type
    for (const prop of OPACITY_PROPS[type] || []) {
      map.setPaintProperty(id, prop, opacity)
    }
  }
}

/** Show the details of the clicked feature for layers that define popupFields. Text only, never HTML. */
function showFeaturePopup(map, e, popupLayers) {
  const ids = Object.keys(popupLayers).filter(
    (id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none',
  )
  if (!ids.length) return
  const feature = map.queryRenderedFeatures(e.point, { layers: ids })[0]
  if (!feature) return
  const rows = popupLayers[feature.layer.id]
    .map(({ key, label }) => [label, feature.properties?.[key]])
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
  if (!rows.length) return

  const body = document.createElement('div')
  body.className = 'feature-popup'
  for (const [label, value] of rows) {
    const row = document.createElement('p')
    const k = document.createElement('strong')
    k.textContent = label
    const v = document.createElement('span')
    v.textContent = String(value)
    row.append(k, v)
    body.append(row)
  }
  new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setDOMContent(body).addTo(map)
}

export default function MapView({
  ghana,
  basemap,
  dimOutside,
  layerState,
  catalogue,
  aoi,
  onAoiChange,
  focus,
  weights,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const datasetLayerIds = useRef({}) // dataset id -> map layer ids
  const drawModeRef = useRef('none')
  const pointsRef = useRef([])
  const cursorRef = useRef(null)
  const onAoiChangeRef = useRef(onAoiChange)
  const popupLayersRef = useRef({}) // map layer id -> fields to show when a feature is clicked

  const [ready, setReady] = useState(false)
  const [drawMode, setDrawModeState] = useState('none')
  const [vertexCount, setVertexCount] = useState(0)
  const [coords, setCoords] = useState(null)
  const [zoom, setZoom] = useState(null)

  useEffect(() => {
    onAoiChangeRef.current = onAoiChange
  }, [onAoiChange])

  // ---- drawing -------------------------------------------------------------

  const renderDraft = useCallback(() => {
    const map = mapRef.current
    if (!map || !map.getSource('aoi-draft')) return
    const mode = drawModeRef.current
    const pts = pointsRef.current
    const cur = cursorRef.current
    const features = []

    if (mode === 'polygon' && pts.length > 0) {
      const path = cur ? [...pts, cur] : [...pts]
      if (path.length >= 2) {
        features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: path } })
      }
      if (path.length >= 3) features.push(polygonFeature(path))
      pts.forEach((p) => features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }))
    } else if (mode === 'rectangle' && pts.length === 1) {
      const end = cur || pts[0]
      features.push(polygonFeature(rectangleFrom(pts[0], end)))
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: pts[0] } })
    }
    map.getSource('aoi-draft').setData({ type: 'FeatureCollection', features })
  }, [])

  const endDrawing = useCallback(() => {
    const map = mapRef.current
    drawModeRef.current = 'none'
    pointsRef.current = []
    cursorRef.current = null
    setDrawModeState('none')
    setVertexCount(0)
    if (map) {
      map.getCanvas().style.cursor = ''
      map.doubleClickZoom.enable()
      renderDraft()
    }
  }, [renderDraft])

  const startDrawing = useCallback(
    (mode) => {
      const map = mapRef.current
      if (!map) return
      pointsRef.current = []
      cursorRef.current = null
      drawModeRef.current = mode
      setDrawModeState(mode)
      setVertexCount(0)
      map.getCanvas().style.cursor = 'crosshair'
      map.doubleClickZoom.disable()
      renderDraft()
    },
    [renderDraft],
  )

  const finishPolygon = useCallback(() => {
    const pts = pointsRef.current
    if (pts.length < 3) return
    const feature = polygonFeature(pts, { kind: 'polygon' })
    endDrawing()
    onAoiChangeRef.current(feature)
  }, [endDrawing])

  // ---- map setup -----------------------------------------------------------

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildBaseStyle(basemap),
      bounds: GHANA_BBOX,
      fitBoundsOptions: { padding: { top: 64, right: 24, bottom: 60, left: 24 } },
      maxBounds: MAX_BOUNDS,
      minZoom: 4.5,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    })
    mapRef.current = map

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')
    map.touchZoomRotate.disableRotation()

    map.on('load', () => {
      map.addSource('terrain-dem', {
        type: 'raster-dem',
        tiles: TERRAIN_TILES.tiles,
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14,
        attribution: TERRAIN_TILES.attribution,
      })
      map.addLayer({
        id: 'hillshade',
        type: 'hillshade',
        source: 'terrain-dem',
        paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-shadow-color': '#1b2a38',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#3a4a5a',
          'hillshade-illumination-direction': 315,
        },
      })

      map.addSource('ghana', { type: 'geojson', data: ghana })
      map.addSource('ghana-mask', { type: 'geojson', data: outsideMask(ghana) })
      map.addLayer({
        id: 'ghana-mask',
        type: 'fill',
        source: 'ghana-mask',
        layout: { visibility: 'none' },
        paint: { 'fill-color': '#e8edef', 'fill-opacity': 0.78 },
      })
      map.addLayer({ id: 'ghana-fill', type: 'fill', source: 'ghana', paint: { 'fill-color': '#3b6a4e', 'fill-opacity': 0.22 } })
      map.addLayer({ id: 'ghana-casing', type: 'line', source: 'ghana', paint: { 'line-color': '#ffffff', 'line-width': 4.5, 'line-opacity': 0.7 } })
      map.addLayer({ id: 'ghana-outline', type: 'line', source: 'ghana', paint: { 'line-color': INK, 'line-width': 1.6 } })

      map.addSource('aoi', { type: 'geojson', data: EMPTY_FC })
      map.addLayer({ id: 'aoi-fill', type: 'fill', source: 'aoi', paint: { 'fill-color': AMBER, 'fill-opacity': 0.18 } })
      map.addLayer({ id: 'aoi-line', type: 'line', source: 'aoi', paint: { 'line-color': AMBER, 'line-width': 2.6 } })

      map.addSource('aoi-draft', { type: 'geojson', data: EMPTY_FC })
      map.addLayer({
        id: 'draft-fill',
        type: 'fill',
        source: 'aoi-draft',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': AMBER, 'fill-opacity': 0.12 },
      })
      map.addLayer({
        id: 'draft-line',
        type: 'line',
        source: 'aoi-draft',
        filter: ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'Polygon']],
        paint: { 'line-color': AMBER, 'line-width': 2, 'line-dasharray': [2, 1.5] },
      })
      map.addLayer({
        id: 'draft-points',
        type: 'circle',
        source: 'aoi-draft',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': AMBER, 'circle-stroke-width': 2 },
      })
      setReady(true)
    })

    map.on('mousemove', (e) => {
      setCoords({ lng: e.lngLat.lng, lat: e.lngLat.lat })
      if (drawModeRef.current !== 'none' && pointsRef.current.length > 0) {
        cursorRef.current = [e.lngLat.lng, e.lngLat.lat]
        renderDraft()
      }
    })
    map.on('mouseout', () => setCoords(null))
    map.on('zoom', () => setZoom(map.getZoom()))
    setZoom(map.getZoom())

    map.on('click', (e) => {
      const mode = drawModeRef.current
      if (mode === 'none') {
        showFeaturePopup(map, e, popupLayersRef.current)
        return
      }
      const p = [e.lngLat.lng, e.lngLat.lat]
      if (mode === 'polygon') {
        pointsRef.current.push(p)
        setVertexCount(pointsRef.current.length)
        renderDraft()
      } else if (mode === 'rectangle') {
        if (pointsRef.current.length === 0) {
          pointsRef.current = [p]
          setVertexCount(1)
          renderDraft()
        } else {
          const feature = polygonFeature(rectangleFrom(pointsRef.current[0], p), { kind: 'rectangle' })
          endDrawing()
          onAoiChangeRef.current(feature)
        }
      }
    })

    map.on('dblclick', (e) => {
      if (drawModeRef.current !== 'polygon') return
      e.preventDefault()
      // The two clicks of a double-click each added a point; drop the duplicate.
      pointsRef.current.pop()
      finishPolygon()
    })

    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(containerRef.current)

    return () => {
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      setReady(false)
    }
    // The map is created once. Later changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- keyboard while drawing ----------------------------------------------

  useEffect(() => {
    if (drawMode === 'none') return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') endDrawing()
      else if (e.key === 'Enter' && drawMode === 'polygon') finishPolygon()
      else if (e.key === 'Backspace' && drawMode === 'polygon') {
        e.preventDefault()
        pointsRef.current.pop()
        setVertexCount(pointsRef.current.length)
        renderDraft()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawMode, endDrawing, finishPolygon, renderDraft])

  // ---- sync props to the map -----------------------------------------------

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    for (const b of BASEMAPS) {
      if (map.getLayer(`bm-${b.id}`)) {
        map.setLayoutProperty(`bm-${b.id}`, 'visibility', b.id === basemap ? 'visible' : 'none')
      }
    }
  }, [ready, basemap])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.setLayoutProperty('ghana-mask', 'visibility', dimOutside ? 'visible' : 'none')
  }, [ready, dimOutside])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return

    const hill = layerState['terrain-hillshade']
    if (hill) {
      map.setLayoutProperty('hillshade', 'visibility', hill.visible ? 'visible' : 'none')
      map.setPaintProperty('hillshade', 'hillshade-exaggeration', hill.opacity)
    }
    const boundary = layerState['ghana-boundary']
    if (boundary) {
      for (const id of ['ghana-fill', 'ghana-casing', 'ghana-outline']) {
        map.setLayoutProperty(id, 'visibility', boundary.visible ? 'visible' : 'none')
      }
      map.setPaintProperty('ghana-fill', 'fill-opacity', boundary.opacity * 0.22)
      map.setPaintProperty('ghana-casing', 'line-opacity', boundary.opacity * 0.7)
      map.setPaintProperty('ghana-outline', 'line-opacity', boundary.opacity)
    }

    // Datasets that arrive from the API with a layerSpec
    for (const ds of catalogue) {
      if (ds.builtin || !ds.layerSpec) continue
      if (ds.status !== 'live' && ds.status !== 'synthetic') continue
      const state = layerState[ds.id]
      if (!state) continue
      if (!datasetLayerIds.current[ds.id]) {
        if (!state.visible) continue // add lazily, on first use
        try {
          datasetLayerIds.current[ds.id] = addDatasetLayers(map, ds, weights)
          if (ds.layerSpec.popupFields) {
            for (const id of datasetLayerIds.current[ds.id]) {
              if (id.endsWith('-fill') || id.endsWith('-pt')) popupLayersRef.current[id] = ds.layerSpec.popupFields
            }
          }
        } catch (err) {
          console.error(`Could not add layer ${ds.id}`, err)
          datasetLayerIds.current[ds.id] = []
        }
      }
      applyLayerState(map, datasetLayerIds.current[ds.id], state.visible, state.opacity)
    }
  }, [ready, layerState, catalogue])

  // Redraw layers that depend on the criterion weights (the Ghana-wide prospectivity map)
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return undefined
    const timer = setTimeout(() => {
      for (const ds of catalogue) {
        const tiles = ds.layerSpec?.tiles
        if (!tiles || !tiles.some((t) => t.includes('{weights}'))) continue
        const src = map.getSource(`ds-${ds.id}`)
        if (src && src.setTiles) src.setTiles(tileUrls(ds.layerSpec, weights))
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [ready, weights, catalogue])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.getSource('aoi').setData(aoi ? { type: 'FeatureCollection', features: [aoi] } : EMPTY_FC)
  }, [ready, aoi])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || !focus) return
    map.fitBounds(
      [
        [focus.bbox[0], focus.bbox[1]],
        [focus.bbox[2], focus.bbox[3]],
      ],
      { padding: 70, duration: 600, maxZoom: 12 },
    )
  }, [ready, focus])

  const resetView = () => {
    mapRef.current?.fitBounds(
      [
        [GHANA_BBOX[0], GHANA_BBOX[1]],
        [GHANA_BBOX[2], GHANA_BBOX[3]],
      ],
      { padding: { top: 64, right: 24, bottom: 60, left: 24 }, duration: 600 },
    )
  }

  const hint =
    drawMode === 'polygon'
      ? vertexCount < 3
        ? 'Click to add corners. You need at least three.'
        : 'Double-click or press Enter to finish. Backspace removes the last corner.'
      : drawMode === 'rectangle'
        ? vertexCount === 0
          ? 'Click one corner of the box.'
          : 'Click the opposite corner.'
        : null

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-canvas" role="application" aria-label="Map of Ghana" />

      <div className="map-tools" role="toolbar" aria-label="Map tools">
        <button
          type="button"
          className={`tool ${drawMode === 'polygon' ? 'is-on' : ''}`}
          onClick={() => (drawMode === 'polygon' ? endDrawing() : startDrawing('polygon'))}
          aria-pressed={drawMode === 'polygon'}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 15l2-9 8-3 4 7-5 6z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          Draw area
        </button>
        <button
          type="button"
          className={`tool ${drawMode === 'rectangle' ? 'is-on' : ''}`}
          onClick={() => (drawMode === 'rectangle' ? endDrawing() : startDrawing('rectangle'))}
          aria-pressed={drawMode === 'rectangle'}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="5" width="13" height="10" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          Draw box
        </button>
        {drawMode === 'polygon' && vertexCount >= 3 && (
          <button type="button" className="tool tool-primary" onClick={finishPolygon}>
            Finish area
          </button>
        )}
        {drawMode !== 'none' && (
          <button type="button" className="tool" onClick={endDrawing}>
            Cancel
          </button>
        )}
        {drawMode === 'none' && aoi && (
          <button type="button" className="tool" onClick={() => onAoiChange(null)}>
            Clear area
          </button>
        )}
        <button type="button" className="tool" onClick={resetView}>
          Show all Ghana
        </button>
      </div>

      {hint && (
        <p className="map-hint" role="status">
          {hint} <span>Esc cancels.</span>
        </p>
      )}

      <div className="map-readout" aria-live="off">
        <span className="readout-item">{coords ? formatLat(coords.lat) : 'Lat'}</span>
        <span className="readout-item">{coords ? formatLng(coords.lng) : 'Lon'}</span>
        <span className="readout-item">{zoom != null ? `Zoom ${zoom.toFixed(1)}` : ''}</span>
      </div>
    </div>
  )
}