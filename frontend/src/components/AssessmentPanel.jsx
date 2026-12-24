import { useEffect, useMemo, useState } from 'react'
import { assessArea } from '../api/client.js'
import { CRITERIA, DEFAULT_WEIGHTS, MIN_COVERAGE } from '../data/criteria.js'
import { describeArea, formatArea, formatLat, formatLng } from '../map/geometry.js'

const CLASS_LABELS = {
  insufficient_data: 'Insufficient data',
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
}

const POSITION_TEXT = {
  inside: 'Inside Ghana',
  partly: 'Partly inside Ghana',
  outside: 'Outside Ghana',
  unknown: 'Could not check',
}

export default function AssessmentPanel({ aoi, ghana, catalogue, weights, onWeights, onZoom }) {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)

  const facts = useMemo(() => (aoi ? describeArea(aoi, ghana) : null), [aoi, ghana])
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0)

  // Ask for an assessment whenever the area, the weights or the catalogue change (weights are debounced).
  useEffect(() => {
    if (!aoi || facts?.position === 'outside') {
      setResult(null)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(async () => {
      const r = await assessArea({ aoi, weights, catalogue })
      if (!cancelled) {
        setResult(r)
        setLoading(false)
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [aoi, weights, catalogue, facts?.position])

  if (!aoi) {
    return (
      <div className="panel-body">
        <h2 className="panel-title">Assessment</h2>
        <div className="empty">
          <p className="empty-lead">No area selected.</p>
          <p>
            Use <strong>Draw area</strong> or <strong>Draw box</strong> on the map. This panel then shows what
            evidence exists for that area and what is still missing.
          </p>
        </div>
        <WeightsBlock weights={weights} onWeights={onWeights} total={totalWeight} coverage={null} />
      </div>
    )
  }

  const criteriaById = Object.fromEntries((result?.criteria || []).map((c) => [c.id, c]))
  const hasClass = result && result.class && result.class !== 'insufficient_data'
  const anySynthetic = (result?.criteria || []).some((c) => c.synthetic || c.mixedSynthetic)

  return (
    <div className="panel-body">
      <h2 className="panel-title">Assessment</h2>

      <section className="block" aria-labelledby="area-heading">
        <h3 id="area-heading" className="block-title">Selected area</h3>
        <dl className="facts">
          <div><dt>Size</dt><dd>{formatArea(facts.areaKm2)}</dd></div>
          <div><dt>Centre</dt><dd>{formatLat(facts.centre.lat)}, {formatLng(facts.centre.lng)}</dd></div>
          <div><dt>Corners</dt><dd>{facts.vertices}</dd></div>
          <div><dt>Position</dt><dd>{POSITION_TEXT[facts.position]}</dd></div>
        </dl>
        <button type="button" className="btn btn-quiet" onClick={() => onZoom(facts.bbox)}>
          Zoom to this area
        </button>
      </section>

      {facts.position === 'outside' ? (
        <p className="notice">This area is outside Ghana, so there is nothing to assess. Draw it again inside the country.</p>
      ) : (
        <>
          <section className="block" aria-labelledby="class-heading" aria-live="polite">
            <h3 id="class-heading" className="block-title">Preliminary screening class</h3>
            {loading && !result ? (
              <p className="muted">Checking what data covers this area…</p>
            ) : result ? (
              <div className={`class-card ${hasClass ? `class-${result.class}` : 'class-none'}`}>
                <p className="class-value">{CLASS_LABELS[result.class] || result.class}</p>
                {hasClass ? (
                  <p className="class-note">
                    A screening class compares areas using the evidence loaded. It does not show that hydrogen is
                    present or can be recovered.
                  </p>
                ) : (
                  <p className="class-note">{result.note || 'Not enough evidence is loaded to give a class for this area.'}</p>
                )}
              </div>
            ) : null}
            {result && (
              <>
                <div className="coverage">
                  <div className="coverage-head">
                    <span>Evidence coverage</span>
                    <span>{Math.round((result.coverage_share ?? 0) * 100)}% of weight backed by data</span>
                  </div>
                  <div className="meter" role="img" aria-label={`${Math.round((result.coverage_share ?? 0) * 100)} percent coverage`}>
                    <span className="meter-fill" style={{ width: `${(result.coverage_share ?? 0) * 100}%` }} />
                    <span className="meter-min" style={{ left: `${MIN_COVERAGE * 100}%` }} title="Minimum coverage needed for a class" />
                  </div>
                  <p className="fine">A class needs at least {Math.round(MIN_COVERAGE * 100)}% of the weight to be backed by data.</p>
                </div>
                {result.origin === 'local' && (
                  <p className="notice notice-info">
                    The scoring service is not connected, so only data coverage is shown here. No class is calculated in the browser.
                  </p>
                )}
                {anySynthetic && (
                  <p className="notice notice-synth">Some evidence for this area is synthetic test data, not Ghana measurements.</p>
                )}
              </>
            )}
          </section>

          <section className="block" aria-labelledby="crit-heading">
            <h3 id="crit-heading" className="block-title">Evidence by criterion</h3>
            <ul className="criteria">
              {CRITERIA.map((c) => {
                const r = criteriaById[c.id]
                const covered = r?.covered
                const score = typeof r?.score === 'number' ? r.score : null
                const share = totalWeight ? (weights[c.id] / totalWeight) * 100 : 0
                return (
                  <li key={c.id} className="criterion">
                    <div className="criterion-head">
                      <span className="criterion-name">{c.name}</span>
                      <span className="criterion-share">{Math.round(share)}% of weight</span>
                    </div>
                    <p className="criterion-q">{c.question}</p>
                    {covered && score !== null ? (
                      <div className="bar" role="img" aria-label={`${c.name} score ${Math.round(score * 100)} out of 100`}>
                        <span className="bar-fill" style={{ width: `${score * 100}%` }} />
                      </div>
                    ) : (
                      <div className="bar bar-unknown" role="img" aria-label={`${c.name}: no data, unknown`} />
                    )}
                    <p className="criterion-state">
                      {covered
                        ? score !== null
                          ? `Score ${Math.round(score * 100)} of 100`
                          : 'Data loaded. Score comes from the scoring service.'
                        : 'Unknown. No data loaded for this.'}
                    </p>
                    {r?.evidence?.length > 0 && (
                      <ul className="evidence">
                        {r.evidence.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                    <p className="criterion-ind">Looks at: {c.indicators}.</p>
                  </li>
                )
              })}
            </ul>
            <p className="fine">Hatching means unknown. An empty bar would mean data exists and the score is low.</p>
          </section>
        </>
      )}

      <WeightsBlock weights={weights} onWeights={onWeights} total={totalWeight} coverage={result} />
    </div>
  )
}

function WeightsBlock({ weights, onWeights, total }) {
  const changed = CRITERIA.some((c) => weights[c.id] !== DEFAULT_WEIGHTS[c.id])
  return (
    <section className="block" aria-labelledby="w-heading">
      <h3 id="w-heading" className="block-title">Criterion weights</h3>
      <p className="fine">
        Starting weights are equal and have not been calibrated. The geoscience lead should set each one and
        record the reason before results go in front of reviewers.
      </p>
      <ul className="weights">
        {CRITERIA.map((c) => (
          <li key={c.id}>
            <label className="weight-row">
              <span className="weight-name">{c.name}</span>
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={weights[c.id]}
                onChange={(e) => onWeights({ ...weights, [c.id]: Number(e.target.value) })}
              />
              <span className="weight-val">{total ? Math.round((weights[c.id] / total) * 100) : 0}%</span>
            </label>
          </li>
        ))}
      </ul>
      {total === 0 && <p className="notice">All weights are zero. Raise at least one.</p>}
      {changed && (
        <button type="button" className="btn btn-quiet" onClick={() => onWeights({ ...DEFAULT_WEIGHTS })}>
          Reset to equal weights
        </button>
      )}
    </section>
  )
}
