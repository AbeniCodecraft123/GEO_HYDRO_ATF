import { Swatch } from './StatusBadge.jsx'
import { STATUS_HELP, STATUS_LABELS } from '../data/catalogue.js'
import { CRITERIA } from '../data/criteria.js'

export default function MethodPage() {
  return (
    <main className="page page-prose">
      <header className="page-head">
        <h1>How to read this tool</h1>
        <p className="lede">
          GeoHydro GH helps researchers decide where to look more closely for natural hydrogen in Ghana. It
          organises evidence and shows its gaps. It does not find hydrogen.
        </p>
      </header>

      <section>
        <h2>Three terms we keep apart</h2>
        <dl className="terms">
          <div>
            <dt>Geological indicator</dt>
            <dd>A mapped or measured feature that can go with hydrogen systems, such as ultramafic rock or a deep fault.</dd>
          </div>
          <div>
            <dt>Preliminary prospectivity</dt>
            <dd>A relative ranking of areas based on the indicators we hold. It says where evidence is stronger, not what lies underground.</dd>
          </div>
          <div>
            <dt>Confirmed occurrence</dt>
            <dd>Hydrogen measured in the ground or in gas samples. Nothing in this tool is one.</dd>
          </div>
        </dl>
      </section>

      <section>
        <h2>How missing data is treated</h2>
        <p>
          If no data covers an area, the answer for that criterion is “unknown”, drawn with hatching. It is never
          scored as low. An area needs at least 60% of the criterion weight backed by data before a class is shown at
          all.
        </p>
      </section>

      <section>
        <h2>What the data labels mean</h2>
        <ul className="legend-list">
          {Object.keys(STATUS_LABELS).map((s) => (
            <li key={s}>
              <Swatch status={s} />
              <span><strong>{STATUS_LABELS[s]}.</strong> {STATUS_HELP[s]}</span>
            </li>
          ))}
        </ul>
        <p>Synthetic data is used only to test the software. Whenever it is on screen, a purple notice says so.</p>
      </section>

      <section>
        <h2>The criteria</h2>
        <p>The criteria follow the stages a hydrogen system needs: a source, a route, structure, a surface sign, and a place to hold it.</p>
        <ul className="plain-list">
          {CRITERIA.map((c) => (
            <li key={c.id}>
              <strong>{c.name}.</strong> {c.question} Looks at: {c.indicators.toLowerCase()}.
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Where AI is used</h2>
        <p>
          Scores come from conventional GIS and statistics with open, documented weights. AI is limited to searching
          and summarising approved public papers and reports, with every answer linked to its source. Restricted
          data, including anything from GNPC, is never sent to an outside AI service without written permission.
        </p>
      </section>

      <section>
        <h2>What this tool cannot tell you</h2>
        <ul className="plain-list">
          <li>Whether hydrogen exists, how much, or whether it could be produced.</li>
          <li>Whether to drill or invest. A screening class is never a stand-alone basis for that.</li>
          <li>Anything about areas without data, other than that the data is missing.</li>
        </ul>
        <p>Specialist geologists and geophysicists should review any interpretation before it is used.</p>
      </section>
    </main>
  )
}
