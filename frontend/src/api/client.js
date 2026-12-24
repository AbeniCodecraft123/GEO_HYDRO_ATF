import { API_BASE_URL, } from '../config.js'
import { LOCAL_CATALOGUE } from '../data/catalogue.js'
import { CRITERIA, MIN_COVERAGE } from '../data/criteria.js'

/**
 * Thin wrapper around the GeoHydro GH backend. See docs/API_CONTRACT.md.
 * Every call here fails soft: if the backend is not running, the interface still works and says so.
 */

async function request(path, options = {}, timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      signal: controller.signal,
    })
    if (!res.ok) {
      let detail = ''
      try {
        detail = (await res.json())?.detail || ''
      } catch {
        /* response had no JSON body */
      }
      throw new Error(detail || `Request failed (${res.status})`)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

export async function checkHealth() {
  try {
    await request('/health', {}, 3000)
    return true
  } catch {
    return false
  }
}

/** Catalogue from the API, or the local planned catalogue when the API is unreachable. */
export async function fetchCatalogue() {
  try {
    const data = await request('/datasets')
    const items = Array.isArray(data) ? data : data.datasets
    if (!Array.isArray(items)) throw new Error('Unexpected catalogue format')
    // Keep the built-in reference layers, which the interface draws itself.
    const builtin = LOCAL_CATALOGUE.filter((d) => d.builtin)
    const fromApi = items.filter((d) => !builtin.some((b) => b.id === d.id))
    return { items: [...builtin, ...fromApi], source: 'api' }
  } catch {
    return { items: LOCAL_CATALOGUE, source: 'local' }
  }
}

/**
 * Which criteria have usable evidence for the catalogue as it stands.
 * A criterion counts as covered if at least one of its datasets is live or synthetic
 * and is not view-only. Missing data is reported as unknown, never as a low score.
 */
export function computeCoverage(catalogue) {
  const byId = Object.fromEntries(catalogue.map((d) => [d.id, d]))
  return CRITERIA.map((c) => {
    const usable = c.datasets
      .map((id) => byId[id])
      .filter((d) => d && (d.status === 'live' || d.status === 'synthetic') && !d.viewOnly)
    const synthetic = usable.some((d) => d.status === 'synthetic')
    return {
      id: c.id,
      covered: usable.length > 0,
      synthetic: usable.length > 0 && usable.every((d) => d.status === 'synthetic'),
      mixedSynthetic: synthetic,
      datasets: usable.map((d) => d.id),
    }
  })
}

/**
 * Ask the backend for an assessment of an area. If the backend is not reachable, fall back to a
 * local answer that only reports data coverage. The fallback never produces a prospectivity class.
 */
export async function assessArea({ aoi, weights, catalogue }) {
  try {
    const result = await request(
      '/assess',
      { method: 'POST', body: JSON.stringify({ aoi, weights }) },
      20000,
    )
    return { ...result, origin: 'api' }
  } catch (err) {
    const coverage = computeCoverage(catalogue)
    const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1
    const covered = coverage.reduce((sum, c) => sum + (c.covered ? weights[c.id] || 0 : 0), 0)
    const share = covered / total
    return {
      origin: 'local',
      class: 'insufficient_data',
      coverage_share: share,
      meets_minimum: share >= MIN_COVERAGE,
      criteria: coverage,
      note:
        share >= MIN_COVERAGE
          ? 'Enough data is loaded, but the scoring service is not connected. Start the backend to get a class.'
          : 'Not enough evidence is loaded to give a class for this area.',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/** Ask the evidence explorer a question. Throws if the backend cannot answer. */
export async function askDocuments(question) {
  const data = await request('/ask', { method: 'POST', body: JSON.stringify({ question }) }, 60000)
  return {
    answer: data.answer,
    sources: Array.isArray(data.sources) ? data.sources : [],
  }
}
