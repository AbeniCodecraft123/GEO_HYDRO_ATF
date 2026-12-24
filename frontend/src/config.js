export const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')

// Rough bounds of Ghana: [west, south, east, north]
export const GHANA_BBOX = [-3.27, 4.73, 1.2, 11.17]

// Panning is limited to a generous box around Ghana
export const MAX_BOUNDS = [
  [-7.5, 2.5],
  [4.5, 13],
]
