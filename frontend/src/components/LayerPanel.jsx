import { BASEMAPS } from '../map/basemaps.js'
import { Swatch } from './StatusBadge.jsx'
import { STATUS_LABELS } from '../data/catalogue.js'

function isAvailable(ds) {
  if (ds.builtin) return true
  return (ds.status === 'live' || ds.status === 'synthetic') && Boolean(ds.layerSpec)
}

function unavailableReason(ds) {
  if (ds.status === 'pending') return `Awaiting data from ${ds.custodian.split(',')[0].split('(')[0].trim()}`
  if (ds.status === 'restricted') return 'Restricted. Permission to be confirmed'
  return 'No map layer provided yet'
}

export default function LayerPanel({
  catalogue,
  catalogueSource,
  layerState,
  onLayerChange,
  basemap,
  onBasemap,
  dimOutside,
  onDimOutside,
}) {
  const live = catalogue.filter(isAvailable)
  const waiting = catalogue.filter((d) => !isAvailable(d))

  return (
    <div className="panel-body">
      <h2 className="panel-title">Layers</h2>

      <section aria-labelledby="bm-heading" className="block">
        <h3 id="bm-heading" className="block-title">Background map</h3>
        <div className="segmented" role="radiogroup" aria-labelledby="bm-heading">
          {BASEMAPS.map((b) => (
            <label key={b.id} className={`seg ${basemap === b.id ? 'is-on' : ''}`}>
              <input
                type="radio"
                name="basemap"
                value={b.id}
                checked={basemap === b.id}
                onChange={() => onBasemap(b.id)}
              />
              {b.label}
            </label>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={dimOutside} onChange={(e) => onDimOutside(e.target.checked)} />
          Dim everything outside Ghana
        </label>
      </section>

      <section aria-labelledby="live-heading" className="block">
        <h3 id="live-heading" className="block-title">On the map</h3>
        <ul className="layer-list">
          {live.map((ds) => {
            const state = layerState[ds.id] || { visible: false, opacity: 0.8 }
            return (
              <li key={ds.id} className="layer-row">
                <div className="layer-main">
                  <label className="layer-name">
                    <input
                      type="checkbox"
                      checked={state.visible}
                      onChange={(e) => onLayerChange(ds.id, { visible: e.target.checked })}
                    />
                    <Swatch status={ds.status} />
                    <span>{ds.name}</span>
                  </label>
                  <span className="layer-meta">
                    {ds.category}
                    {ds.status === 'synthetic' ? ', synthetic test data' : ''}
                  </span>
                </div>
                {state.visible && ds.layerSpec?.colorBy && (
                  <div className="legend">
                    <ul>
                      {Object.entries(ds.layerSpec.colorBy.colors).map(([value, color]) => (
                        <li key={value}>
                          <span className="legend-chip" style={{ background: color }} aria-hidden="true" />
                          {value.charAt(0).toUpperCase() + value.slice(1)}
                        </li>
                      ))}
                    </ul>
                    {ds.layerSpec.popupFields && <p className="fine">Click a unit on the map to see its details.</p>}
                    {ds.layerSpec.note && <p className="fine legend-note">{ds.layerSpec.note}</p>}
                  </div>
                )}
                {state.visible && ds.layerSpec?.ramp && (
                  <div className="legend">
                    <div
                      className="ramp"
                      style={{ background: `linear-gradient(90deg, ${ds.layerSpec.ramp.colors.join(', ')})` }}
                      role="img"
                      aria-label={`Colour scale from ${ds.layerSpec.ramp.low} to ${ds.layerSpec.ramp.high}`}
                    />
                    <div className="ramp-labels">
                      <span>{ds.layerSpec.ramp.low}</span>
                      <span>{ds.layerSpec.ramp.high}</span>
                    </div>
                    {ds.layerSpec.help && <p className="fine">{ds.layerSpec.help}</p>}
                  </div>
                )}
                {state.visible && (
                  <label className="slider-row">
                    <span className="sr-only">Strength of {ds.name}</span>
                    <span className="slider-label">{ds.id === 'terrain-hillshade' ? 'Shading' : 'Opacity'}</span>
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.05"
                      value={state.opacity}
                      onChange={(e) => onLayerChange(ds.id, { opacity: Number(e.target.value) })}
                    />
                  </label>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-labelledby="wait-heading" className="block">
        <h3 id="wait-heading" className="block-title">Not on the map yet</h3>
        <ul className="layer-list">
          {waiting.map((ds) => (
            <li key={ds.id} className="layer-row is-waiting">
              <div className="layer-main">
                <span className="layer-name is-disabled">
                  <Swatch status={ds.status} />
                  <span>{ds.name}</span>
                </span>
                <span className="layer-meta">
                  {STATUS_LABELS[ds.status]}. {unavailableReason(ds)}.
                </span>
              </div>
            </li>
          ))}
        </ul>
        <p className="fine">
          A layer switches on here once the backend reports the dataset as live and supplies a layer
          for it. Catalogue source: {catalogueSource === 'api' ? 'backend' : 'built-in plan (backend not connected)'}.
        </p>
      </section>
    </div>
  )
}