import { useCallback, useEffect, useMemo, useState } from 'react'
import MapView from './components/MapView.jsx'
import LayerPanel from './components/LayerPanel.jsx'
import AssessmentPanel from './components/AssessmentPanel.jsx'
import AskPanel from './components/AskPanel.jsx'
import DatasetsPage from './components/DatasetsPage.jsx'
import MethodPage from './components/MethodPage.jsx'
import { checkHealth, fetchCatalogue } from './api/client.js'
import { LOCAL_CATALOGUE } from './data/catalogue.js'
import { DEFAULT_WEIGHTS } from './data/criteria.js'
import ghana from './data/ghana.json'

const PAGES = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'datasets', label: 'Datasets' },
  { id: 'method', label: 'Method' },
]

function usePage() {
  const read = () => {
    const h = window.location.hash.replace('#', '')
    return PAGES.some((p) => p.id === h) ? h : 'explorer'
  }
  const [page, setPage] = useState(read)
  useEffect(() => {
    const onHash = () => setPage(read())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return page
}

function defaultsFor(catalogue, existing = {}) {
  const next = { ...existing }
  for (const d of catalogue) {
    if (next[d.id]) continue
    if (d.id === 'terrain-hillshade') next[d.id] = { visible: true, opacity: 0.55 }
    else if (d.id === 'ghana-boundary') next[d.id] = { visible: true, opacity: 1 }
    else next[d.id] = { visible: false, opacity: 0.8 }
  }
  return next
}

export default function App() {
  const page = usePage()

  const [catalogue, setCatalogue] = useState(LOCAL_CATALOGUE)
  const [catalogueSource, setCatalogueSource] = useState('local')
  const [backendUp, setBackendUp] = useState(false)

  const [layerState, setLayerState] = useState(() => defaultsFor(LOCAL_CATALOGUE))
  const [basemap, setBasemap] = useState('light')
  const [dimOutside, setDimOutside] = useState(false)
  const [aoi, setAoi] = useState(null)
  const [focus, setFocus] = useState(null)
  const [weights, setWeights] = useState({ ...DEFAULT_WEIGHTS })

  const [rightTab, setRightTab] = useState('assess')
  const [mobileView, setMobileView] = useState('map')

  // Backend status, checked now and then every 20 seconds
  useEffect(() => {
    let alive = true
    const tick = async () => {
      const up = await checkHealth()
      if (!alive) return
      setBackendUp(up)
      const { items, source } = await fetchCatalogue()
      if (!alive) return
      setCatalogue((prev) => (JSON.stringify(prev) === JSON.stringify(items) ? prev : items))
      setCatalogueSource(source)
      setLayerState((prev) => defaultsFor(items, prev))
    }
    tick()
    const id = setInterval(tick, 20000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  const onLayerChange = useCallback((id, patch) => {
    setLayerState((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }, [])

  const onZoom = useCallback((bbox) => {
    setFocus({ bbox, nonce: Date.now() })
    setMobileView('map')
  }, [])

  const syntheticVisible = useMemo(
    () => catalogue.some((d) => d.status === 'synthetic' && layerState[d.id]?.visible),
    [catalogue, layerState],
  )

  const mobileTabs = [
    { id: 'map', label: 'Map', on: mobileView === 'map', go: () => setMobileView('map') },
    { id: 'layers', label: 'Layers', on: mobileView === 'layers', go: () => setMobileView('layers') },
    {
      id: 'assess',
      label: 'Assessment',
      on: mobileView === 'right' && rightTab === 'assess',
      go: () => {
        setRightTab('assess')
        setMobileView('right')
      },
    },
    {
      id: 'ask',
      label: 'Ask',
      on: mobileView === 'right' && rightTab === 'ask',
      go: () => {
        setRightTab('ask')
        setMobileView('right')
      },
    },
  ]

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#explorer" aria-label="GeoHydro GH, explorer">
          <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 21c4-9 10-13 26-11" />
              <path d="M3 26c5-8 11-11 26-9" />
              <path d="M3 16c3-6 9-10 26-9" className="brand-accent" />
            </g>
          </svg>
          <span className="brand-name">GeoHydro GH</span>
        </a>
        <nav className="nav" aria-label="Main">
          {PAGES.map((p) => (
            <a key={p.id} href={`#${p.id}`} className={page === p.id ? 'is-on' : ''} aria-current={page === p.id ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
        <p className={`backend ${backendUp ? 'is-up' : 'is-down'}`} title="Status of the GeoHydro GH backend">
          <span className="dot" aria-hidden="true" />
          {backendUp ? 'Backend connected' : 'Backend not connected'}
        </p>
      </header>

      <p className="safety" role="note">
        Preliminary screening tool. A class on this map is not evidence that hydrogen is present or recoverable.
      </p>
      {syntheticVisible && (
        <p className="synthetic-note" role="alert">
          Synthetic test data is switched on. It is not Ghana measurements and must not be shown as such.
        </p>
      )}

      {page === 'explorer' && (
        <div className="explorer" data-mobile={mobileView}>
          <aside className="panel panel-left" aria-label="Layers">
            <LayerPanel
              catalogue={catalogue}
              catalogueSource={catalogueSource}
              layerState={layerState}
              onLayerChange={onLayerChange}
              basemap={basemap}
              onBasemap={setBasemap}
              dimOutside={dimOutside}
              onDimOutside={setDimOutside}
            />
          </aside>

          <main className="stage">
            <MapView
              ghana={ghana}
              basemap={basemap}
              dimOutside={dimOutside}
              layerState={layerState}
              catalogue={catalogue}
              aoi={aoi}
              onAoiChange={setAoi}
              focus={focus}
              weights={weights}
            />
          </main>

          <aside className="panel panel-right" aria-label="Assessment and documents">
            <div className="tabs" role="tablist" aria-label="Right panel">
              <button type="button" role="tab" aria-selected={rightTab === 'assess'} className={rightTab === 'assess' ? 'is-on' : ''} onClick={() => setRightTab('assess')}>
                Assessment
              </button>
              <button type="button" role="tab" aria-selected={rightTab === 'ask'} className={rightTab === 'ask' ? 'is-on' : ''} onClick={() => setRightTab('ask')}>
                Ask the documents
              </button>
            </div>
            {rightTab === 'assess' ? (
              <AssessmentPanel aoi={aoi} ghana={ghana} catalogue={catalogue} weights={weights} onWeights={setWeights} onZoom={onZoom} />
            ) : (
              <AskPanel backendUp={backendUp} />
            )}
          </aside>

          <nav className="mobile-bar" aria-label="Sections">
            {mobileTabs.map((t) => (
              <button key={t.id} type="button" className={t.on ? 'is-on' : ''} aria-pressed={t.on} onClick={t.go}>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      )}

      {page === 'datasets' && <DatasetsPage catalogue={catalogue} source={catalogueSource} />}
      {page === 'method' && <MethodPage />}
    </div>
  )
}