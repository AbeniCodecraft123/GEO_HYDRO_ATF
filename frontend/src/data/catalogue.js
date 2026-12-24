/**
 * Planned dataset catalogue (local fallback).
 *
 * When the backend is running, GET /datasets replaces this list. Entries use the same shape,
 * so a dataset becomes a toggleable map layer as soon as the API returns status "live"
 * (or "synthetic") together with a `layerSpec`.
 *
 * status:
 *   live        real data, loaded
 *   synthetic   made-up test data; always flagged in the interface
 *   pending     planned, not yet received
 *   restricted  held by a custodian; access and permission still to be confirmed
 *
 * viewOnly: shown on the map for orientation, but not counted as evidence in an assessment.
 *
 * Nothing in this file invents measurements. Resolution, licence and coverage stay "To confirm"
 * until the custodian or source tells us.
 */
export const LOCAL_CATALOGUE = [
  {
    id: 'ghana-boundary',
    name: 'Ghana national boundary',
    category: 'Reference',
    custodian: 'Natural Earth',
    status: 'live',
    builtin: true,
    viewOnly: true,
    resolution: '1:10 million',
    licence: 'Public domain',
    format: 'GeoJSON',
    limitations: 'Generalised outline for orientation. Not for survey or legal use.',
    criterion: null,
  },
  {
    id: 'terrain-hillshade',
    name: 'Terrain hillshade',
    category: 'Terrain',
    custodian: 'Terrain Tiles on AWS Open Data (built from SRTM and other public sources)',
    status: 'live',
    builtin: true,
    viewOnly: true,
    resolution: 'Varies by zoom (about 30 m at best in Ghana)',
    licence: 'Open, attribution required',
    format: 'Terrarium-encoded elevation tiles',
    limitations: 'Shading is computed in the browser for viewing only. It is not an analysis product.',
    criterion: 'surface',
  },
  {
    id: 'geology',
    name: 'Geological map (lithology and units)',
    category: 'Geology',
    custodian: 'Ghana Geological Survey Authority (GGSA)',
    status: 'pending',
    resolution: 'To confirm',
    licence: 'To confirm',
    format: 'To confirm',
    limitations: 'Needed to locate ultramafic and mafic units and radiogenic granitoids.',
    criterion: 'source',
  },
  {
    id: 'faults',
    name: 'Faults and lineaments',
    category: 'Structure',
    custodian: 'GGSA, plus interpretation from magnetics and terrain',
    status: 'pending',
    resolution: 'To confirm',
    licence: 'To confirm',
    format: 'To confirm',
    limitations: 'Interpreted structures vary with who drew them. Record the interpreter and scale.',
    criterion: 'pathways',
  },
  {
    id: 'magnetics',
    name: 'Airborne magnetic data',
    category: 'Geophysics',
    custodian: 'GGSA / GNPC',
    status: 'restricted',
    resolution: 'To confirm',
    licence: 'To confirm',
    format: 'To confirm',
    limitations: 'Survey line spacing and flight height decide what can be resolved.',
    criterion: 'structure',
  },
  {
    id: 'gravity',
    name: 'Bouguer gravity',
    category: 'Geophysics',
    custodian: 'GGSA / GNPC, or a public global grid',
    status: 'pending',
    resolution: 'To confirm',
    licence: 'To confirm',
    format: 'To confirm',
    limitations: 'Public global grids are coarse. Check the reduction density used.',
    criterion: 'structure',
  },
  {
    id: 'radiometrics',
    name: 'Gamma-ray spectrometry (K, U, Th)',
    category: 'Geophysics',
    custodian: 'GGSA',
    status: 'pending',
    resolution: 'To confirm',
    licence: 'To confirm',
    format: 'To confirm',
    limitations: 'Reflects the top few tens of centimetres of ground only.',
    criterion: 'source',
  },
  {
    id: 'sentinel',
    name: 'Sentinel satellite imagery',
    category: 'Remote sensing',
    custodian: 'Copernicus Data Space Ecosystem',
    status: 'pending',
    resolution: '10 to 60 m depending on band',
    licence: 'Free and open (Copernicus)',
    format: 'Cloud-optimised GeoTIFF after processing',
    limitations: 'Cloud cover and vegetation limit what the surface shows.',
    criterion: 'surface',
  },
  {
    id: 'seismic-wells',
    name: 'Seismic and well-log data',
    category: 'Subsurface',
    custodian: 'Ghana National Petroleum Corporation (GNPC)',
    status: 'restricted',
    resolution: 'To confirm',
    licence: 'Confidential. Written permission needed before any display or sharing.',
    format: 'To confirm',
    limitations: 'Mostly offshore and basin data. Check overlap with crystalline hydrogen settings.',
    criterion: 'reservoir',
  },
]

export const STATUS_LABELS = {
  live: 'Live',
  synthetic: 'Synthetic',
  pending: 'Awaiting data',
  restricted: 'Restricted',
}

export const STATUS_HELP = {
  live: 'Real data, loaded.',
  synthetic: 'Made-up test data. Not Ghana measurements.',
  pending: 'Planned. Not received yet.',
  restricted: 'Held by a custodian. Permission to be confirmed.',
}
