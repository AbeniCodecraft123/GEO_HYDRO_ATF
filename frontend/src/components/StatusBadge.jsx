import { STATUS_HELP, STATUS_LABELS } from '../data/catalogue.js'

/** Small square that carries the data status. Hatching means "no data", which is not the same as "low". */
export function Swatch({ status }) {
  return <span className={`swatch swatch-${status}`} aria-hidden="true" />
}

export default function StatusBadge({ status }) {
  return (
    <span className={`badge badge-${status}`} title={STATUS_HELP[status]}>
      <Swatch status={status} />
      {STATUS_LABELS[status] || status}
    </span>
  )
}
