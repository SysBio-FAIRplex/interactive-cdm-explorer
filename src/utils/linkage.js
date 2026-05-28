/**
 * linkage.js — multi-modal omics linkage helpers shared between the Linkage
 * tab and its tests.
 *
 * The omics linkage chain (per the dashboard convention) is:
 *
 *   VISIT_OCCURRENCE → PROCEDURE_OCCURRENCE → OBSERVATION → SPECIMEN → ASSAY → FILE_ASSET
 *
 * FK semantics across the chain:
 *   PROCEDURE_OCCURRENCE.visit_occurrence_id        → VISIT_OCCURRENCE.visit_occurrence_id
 *   OBSERVATION.visit_occurrence_id                 → VISIT_OCCURRENCE.visit_occurrence_id  (annotated on OBSERVATION)
 *   OBSERVATION.observation_event_id (poly,1147049) → SPECIMEN.specimen_id                  (specimen ↔ visit bridge)
 *   ASSAY.specimen_id                               → SPECIMEN.specimen_id
 *   FILE_ASSET.dataset_id                           → CDM_SOURCE.dataset_id                 (off-chain)
 */

import polyFkMap from '../../schemas/polymorphic_fk_map.json';

export const CHAIN = [
  { table: 'VISIT_OCCURRENCE',     pk: 'visit_occurrence_id' },
  { table: 'PROCEDURE_OCCURRENCE', pk: 'procedure_occurrence_id', fkTo: 'visit_occurrence_id' },
  { table: 'OBSERVATION',          pk: 'observation_id',          fkTo: 'specimen_id (poly)' },
  { table: 'SPECIMEN',             pk: 'specimen_id' },
  { table: 'ASSAY',                pk: 'assay_id',                fkTo: 'specimen_id' },
  { table: 'FILE_ASSET',           pk: 'file_asset_id' },
];

export const CHAIN_IDX = Object.fromEntries(CHAIN.map((c, i) => [c.table, i]));

// concept_id 1147049 = "specimen.specimen_id" — used as the polymorphic
// resolver value when OBSERVATION.observation_event_id points to a SPECIMEN.
const SPECIMEN_RESOLVER_CONCEPT = 1147049;
// concept_id 3015746 = "Specimen source identified" — used by MEASUREMENT
// rows that encode a specimen parent/child pair.
const SPECIMEN_PAIR_CONCEPT = 3015746;

function nullish(v) {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

/**
 * Build the per-patient chain view: for each node in CHAIN, the count and
 * rows the patient has, plus FK-resolution stats for the inbound edge.
 *
 * @param {{ rowsByTable: Object<string, Array<Object>> }} patient
 * @returns {Array<{ table: string, count: number, rows: Array, edge?: Object, visitFk?: Object }>}
 */
export function buildPatientChain(patient) {
  const rowsByTable = patient?.rowsByTable || {};
  const node = (table) => {
    const rows = rowsByTable[table] || [];
    return { table, count: rows.length, rows };
  };
  const out = CHAIN.map((c) => node(c.table));

  const visitIds  = new Set((rowsByTable.VISIT_OCCURRENCE || []).map((r) => r.visit_occurrence_id).filter((x) => !nullish(x)));
  const specIds   = new Set((rowsByTable.SPECIMEN || []).map((r) => r.specimen_id).filter((x) => !nullish(x)));
  const procRows  = rowsByTable.PROCEDURE_OCCURRENCE || [];
  const obsRows   = rowsByTable.OBSERVATION || [];
  const assayRows = rowsByTable.ASSAY || [];

  const procVisitOk  = procRows.filter((r) => !nullish(r.visit_occurrence_id) &&  visitIds.has(r.visit_occurrence_id)).length;
  const procVisitBad = procRows.filter((r) => !nullish(r.visit_occurrence_id) && !visitIds.has(r.visit_occurrence_id)).length;
  const obsVisitOk   = obsRows.filter((r) => !nullish(r.visit_occurrence_id) &&  visitIds.has(r.visit_occurrence_id)).length;
  const obsVisitBad  = obsRows.filter((r) => !nullish(r.visit_occurrence_id) && !visitIds.has(r.visit_occurrence_id)).length;
  const obsSpecOk    = obsRows.filter((r) => Number(r.obs_event_field_concept_id) === SPECIMEN_RESOLVER_CONCEPT &&
                                              !nullish(r.observation_event_id) &&  specIds.has(r.observation_event_id)).length;
  const obsSpecBad   = obsRows.filter((r) => Number(r.obs_event_field_concept_id) === SPECIMEN_RESOLVER_CONCEPT &&
                                              !nullish(r.observation_event_id) && !specIds.has(r.observation_event_id)).length;
  const assaySpecOk  = assayRows.filter((r) => !nullish(r.specimen_id) &&  specIds.has(r.specimen_id)).length;
  const assaySpecBad = assayRows.filter((r) => !nullish(r.specimen_id) && !specIds.has(r.specimen_id)).length;

  out[CHAIN_IDX.PROCEDURE_OCCURRENCE].edge = { ok: procVisitOk,  bad: procVisitBad,  label: '→ VISIT' };
  out[CHAIN_IDX.OBSERVATION].edge          = { ok: 0, bad: 0, label: '(visual continuation; no direct FK)', informational: true };
  out[CHAIN_IDX.SPECIMEN].edge             = { ok: obsSpecOk, bad: obsSpecBad, label: '↔ OBS (poly)', polymorphic: true };
  out[CHAIN_IDX.ASSAY].edge                = { ok: assaySpecOk, bad: assaySpecBad, label: '→ SPECIMEN' };
  out[CHAIN_IDX.OBSERVATION].visitFk       = { ok: obsVisitOk, bad: obsVisitBad };
  return out;
}

/**
 * Roll up linkage stats across a list of patients.
 *
 * @param {Array<{ rowsByTable: Object<string, Array<Object>> }>} patients
 * @returns {{
 *   total: number,
 *   directEdges: Array<{ from: string, to: string, fkCol: string, parentPk: string, intact: number, dangling: number, missing: number }>,
 *   obsToSpecimenPoly: { ok: number, dangling: number, total: number },
 *   specimenPairs: { ok: number, bad: number, total: number },
 *   measurementPoly: { ok: number, dangling: number, resolverMissing: number, total: number }
 * }}
 */
export function linkageStats(patients) {
  const total = patients.length;

  // 1) Direct FK edges
  const edgeDefs = [
    { from: 'VISIT_OCCURRENCE', to: 'PROCEDURE_OCCURRENCE', fkCol: 'visit_occurrence_id', parentPk: 'visit_occurrence_id' },
    { from: 'VISIT_OCCURRENCE', to: 'OBSERVATION',          fkCol: 'visit_occurrence_id', parentPk: 'visit_occurrence_id' },
    { from: 'VISIT_OCCURRENCE', to: 'MEASUREMENT',          fkCol: 'visit_occurrence_id', parentPk: 'visit_occurrence_id' },
    { from: 'SPECIMEN',         to: 'ASSAY',                fkCol: 'specimen_id',         parentPk: 'specimen_id' },
  ];
  const directEdges = edgeDefs.map((e) => {
    let intact = 0, dangling = 0, missing = 0;
    for (const p of patients) {
      const rb = p.rowsByTable || {};
      const parents = (rb[e.from] || []).map((r) => r[e.parentPk]).filter((x) => !nullish(x));
      const children = rb[e.to] || [];
      if (children.length === 0) { missing++; continue; }
      const parentSet = new Set(parents);
      const dangleRows = children.filter((r) => !nullish(r[e.fkCol]) && !parentSet.has(r[e.fkCol]));
      if (dangleRows.length > 0) dangling++; else intact++;
    }
    return { ...e, intact, dangling, missing };
  });

  // 2) Polymorphic FK: OBSERVATION.observation_event_id → SPECIMEN.specimen_id (concept 1147049)
  let obsPolyOk = 0, obsPolyDang = 0, obsPolyTotal = 0;
  for (const p of patients) {
    const rb = p.rowsByTable || {};
    const specIds = new Set((rb.SPECIMEN || []).map((r) => r.specimen_id).filter((x) => !nullish(x)));
    for (const o of (rb.OBSERVATION || [])) {
      if (nullish(o.observation_event_id)) continue;
      if (Number(o.obs_event_field_concept_id) !== SPECIMEN_RESOLVER_CONCEPT) continue;
      obsPolyTotal++;
      if (specIds.has(o.observation_event_id)) obsPolyOk++;
      else obsPolyDang++;
    }
  }

  // 3) Specimen parent-child pairs from MEASUREMENT (concept 3015746)
  let pairOk = 0, pairBad = 0, pairTotal = 0;
  for (const p of patients) {
    const rb = p.rowsByTable || {};
    const specIds = new Set((rb.SPECIMEN || []).map((r) => r.specimen_id).filter((x) => !nullish(x)));
    for (const m of (rb.MEASUREMENT || [])) {
      if (Number(m.measurement_concept_id) !== SPECIMEN_PAIR_CONCEPT) continue;
      pairTotal++;
      const child = m.measurement_event_id;
      const parent = m.value_as_number;
      if (specIds.has(child) && specIds.has(parent)) pairOk++; else pairBad++;
    }
  }

  // 4) General polymorphic resolution: MEASUREMENT.measurement_event_id via map
  let polyOk = 0, polyDang = 0, polyResolverMissing = 0, polyTotal = 0;
  const fieldMap = polyFkMap?.fieldConceptIdMap || {};
  for (const p of patients) {
    const rb = p.rowsByTable || {};
    for (const m of (rb.MEASUREMENT || [])) {
      if (nullish(m.measurement_event_id)) continue;
      polyTotal++;
      const fieldId = String(m.meas_event_field_concept_id);
      const target = fieldMap[fieldId];
      if (!target) { polyResolverMissing++; continue; }
      const targetRows = rb[target.table] || [];
      const ids = new Set(targetRows.map((r) => r[target.column]));
      if (ids.has(m.measurement_event_id)) polyOk++; else polyDang++;
    }
  }

  return {
    total,
    directEdges,
    obsToSpecimenPoly: { ok: obsPolyOk, dangling: obsPolyDang, total: obsPolyTotal },
    specimenPairs:    { ok: pairOk, bad: pairBad, total: pairTotal },
    measurementPoly:  { ok: polyOk, dangling: polyDang, resolverMissing: polyResolverMissing, total: polyTotal },
  };
}
