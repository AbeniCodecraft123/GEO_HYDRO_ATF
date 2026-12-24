/**
 * Evidence criteria used by the assessment panel.
 *
 * These follow the hydrogen system described in the proposal: a source, a way for gas to move,
 * deep structure, surface expression, and somewhere for it to be held and preserved.
 *
 * The starting weights are equal on purpose. They are NOT calibrated. The geoscience lead should
 * set and justify each weight from the literature before any result is shown to reviewers.
 */
export const CRITERIA = [
  {
    id: 'source',
    name: 'Source rocks',
    question: 'Are there rocks that can make hydrogen?',
    indicators: 'Mapped ultramafic and mafic units; elevated uranium, thorium, potassium',
    datasets: ['geology', 'radiometrics'],
  },
  {
    id: 'pathways',
    name: 'Migration pathways',
    question: 'Are there fractures that let gas move?',
    indicators: 'Fault and lineament density and orientation',
    datasets: ['faults', 'geology'],
  },
  {
    id: 'structure',
    name: 'Deep structure',
    question: 'Are there deep-seated structures nearby?',
    indicators: 'Magnetic and gravity gradients, basement boundaries',
    datasets: ['magnetics', 'gravity'],
  },
  {
    id: 'surface',
    name: 'Surface expression',
    question: 'Does the ground show any related features?',
    indicators: 'Terrain form, vegetation and ground patterns in imagery',
    datasets: ['terrain-hillshade', 'sentinel'],
  },
  {
    id: 'reservoir',
    name: 'Reservoir and seal',
    question: 'Could gas be held and kept?',
    indicators: 'Porous rock under a seal, from seismic and well data',
    datasets: ['seismic-wells'],
  },
]

export const DEFAULT_WEIGHTS = Object.fromEntries(CRITERIA.map((c) => [c.id, 20]))

// Share of total weight that must be backed by data before a class can be shown.
export const MIN_COVERAGE = 0.6
