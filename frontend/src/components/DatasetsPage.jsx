import { useMemo, useState } from 'react'
import StatusBadge from './StatusBadge.jsx'
import { STATUS_LABELS } from '../data/catalogue.js'

const FILTERS = ['all', 'live', 'synthetic', 'pending', 'restricted']

export default function DatasetsPage({ catalogue, source }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    const c = { all: catalogue.length }
    for (const d of catalogue) c[d.status] = (c[d.status] || 0) + 1
    return c
  }, [catalogue])

  const rows = catalogue.filter((d) => {
    if (filter !== 'all' && d.status !== filter) return false
    const q = query.trim().toLowerCase()
    if (!q) return true
    return [d.name, d.category, d.custodian].some((v) => (v || '').toLowerCase().includes(q))
  })

  return (
    <main className="page">
      <header className="page-head">
        <h1>Datasets</h1>
        <p className="lede">
          Every dataset the assessment can use, where it comes from, and whether we hold it yet. Missing data is
          listed here so that it is never mistaken for a negative result.
        </p>
      </header>

      <div className="page-tools">
        <div className="chips" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={`chip ${filter === f ? 'is-on' : ''}`}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : STATUS_LABELS[f]} <span className="chip-count">{counts[f] || 0}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <span className="sr-only">Search datasets</span>
          <input
            type="search"
            placeholder="Search by name, category or custodian"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <p className="empty-lead">No datasets match.</p>
          <p>Clear the search or pick a different status.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Dataset</th>
                <th scope="col">Status</th>
                <th scope="col">Custodian</th>
                <th scope="col">Resolution</th>
                <th scope="col">Licence and access</th>
                <th scope="col">Known limits</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <th scope="row" data-label="Dataset">
                    <span className="cell-name">{d.name}</span>
                    <span className="cell-sub">{d.category}, {d.format}</span>
                  </th>
                  <td data-label="Status"><StatusBadge status={d.status} /></td>
                  <td data-label="Custodian">{d.custodian}</td>
                  <td data-label="Resolution">{d.resolution}</td>
                  <td data-label="Licence and access">{d.licence}</td>
                  <td data-label="Known limits">{d.limitations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fine">
        Catalogue source: {source === 'api' ? 'the backend' : 'the built-in plan, because the backend is not connected'}.
        Entries marked “To confirm” have not been checked with the custodian yet.
      </p>
    </main>
  )
}
