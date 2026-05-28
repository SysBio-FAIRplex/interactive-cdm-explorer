/**
 * Patient-attribution walker.
 *
 * Each schema declares a `patientAttribution` block telling this module how to
 * find which patient a given row belongs to. Supported flavors:
 *
 *   { "via": "direct" }                          // table IS PERSON, OR has
 *                                                // a person_id column
 *
 *   { "via": "direct", "column": "subject_id" }  // direct person column with
 *                                                // a non-default name (COHORT)
 *
 *   { "via": "fk", "column": "<colName>",        // follow FK to another
 *     "table": "<TARGET>", "fallback": { … } }   // attributed table
 *
 *   { "via": "shared_fk", "column": "<colName>", // FK value shared across
 *     "throughTable": "<TARGET>" }               // patients → ARRAY of pids
 *
 *   { "via": "fact_relationship" }               // FACT_RELATIONSHIP rows:
 *                                                // resolve both sides via
 *                                                // polymorphic concept lookup
 *
 *   { "via": "global" }                          // no patient attribution
 *                                                // (CDM_SOURCE, LOCATION, …)
 *
 * Returns `{ [tableName]: { [rowIdx]: pid | [pid, pid, …] } }`. A string value
 * means single-patient attribution; an array means multi-patient. The consumer
 * (`resolvePersonAction` in App.jsx) treats arrays as 'remove' only when EVERY
 * listed pid is removed.
 */

import { resolveDomainConceptId } from './polymorphicResolver';

function trimStr(v) {
  if (v == null) return '';
  return String(v).trim();
}

/**
 * Build the personIdByRow map for the entire state.
 * @param {{nodes: Array<{id, data:{schema, rows}}>}} state
 * @returns {Object<string, Object<string, string|string[]>>}
 */
export function buildPersonIdMap(state) {
  const out = {};
  const byId = {};
  for (const n of state.nodes) byId[n.id] = n;

  const cache = {};

  // Lazy, memoized per-table attribution. Tables that depend on other tables
  // recurse into them; the cache prevents work duplication and breaks cycles.
  function attributionFor(tableName) {
    if (cache[tableName] !== undefined) return cache[tableName];
    cache[tableName] = {}; // mark in-progress (also the empty-result default)
    const node = byId[tableName];
    if (!node) return cache[tableName];
    const schema = node.data?.schema;
    const rows = node.data?.rows || [];
    if (!schema) return cache[tableName];
    const decl = schema.patientAttribution;
    if (!decl || decl.via === 'global') return cache[tableName];

    let rowMap = {};
    if (decl.via === 'direct') {
      rowMap = attribDirect(schema, rows, decl);
    } else if (decl.via === 'fk') {
      rowMap = attribFk(rows, decl, attributionFor, byId);
      if (decl.fallback) {
        const fb = attribFallback(rows, decl.fallback, attributionFor, byId);
        for (const idxStr of Object.keys(fb)) {
          if (rowMap[idxStr] == null) rowMap[idxStr] = fb[idxStr];
        }
      }
    } else if (decl.via === 'shared_fk') {
      rowMap = attribFallback(rows, decl, attributionFor, byId);
    } else if (decl.via === 'fact_relationship') {
      rowMap = attribFactRelationship(rows, attributionFor, byId);
    }

    cache[tableName] = rowMap;
    return rowMap;
  }

  for (const n of state.nodes) {
    const m = attributionFor(n.id);
    if (m && Object.keys(m).length > 0) out[n.id] = m;
  }
  return out;
}

// ── Strategies ───────────────────────────────────────────────────────────────

function attribDirect(schema, rows, decl) {
  let col = decl.column;
  if (!col) {
    col = schema.tableName === 'PERSON' ? schema.primaryKey : 'person_id';
  }
  const out = {};
  for (let i = 0; i < rows.length; i++) {
    const v = trimStr(rows[i]?.values?.[col]);
    if (v !== '') out[i] = v;
  }
  return out;
}

function attribFk(rows, decl, attributionFor, byId) {
  const targetNode = byId[decl.table];
  if (!targetNode) return {};
  const targetSchema = targetNode.data?.schema;
  const targetRows = targetNode.data?.rows || [];
  const targetPk = targetSchema?.primaryKey;
  if (!targetPk) return {};

  // First make sure the target table's attribution is computed; the recursion
  // happens here.
  const targetMap = attributionFor(decl.table);

  // pkValue → rowIdx in target
  const pkToIdx = {};
  for (let i = 0; i < targetRows.length; i++) {
    const v = trimStr(targetRows[i]?.values?.[targetPk]);
    if (v !== '') pkToIdx[v] = i;
  }

  const out = {};
  for (let i = 0; i < rows.length; i++) {
    const v = trimStr(rows[i]?.values?.[decl.column]);
    if (v === '') continue;
    const tgtIdx = pkToIdx[v];
    if (tgtIdx === undefined) continue;
    const pid = targetMap[tgtIdx];
    if (pid != null) out[i] = pid;
  }
  return out;
}

function attribFallback(rows, fallback, attributionFor, byId) {
  const throughNode = byId[fallback.throughTable];
  if (!throughNode) return {};
  const throughRows = throughNode.data?.rows || [];
  const throughMap = attributionFor(fallback.throughTable);

  // Build colValue → Set<pid> across the THROUGH table.
  const valueToPids = {};
  for (let i = 0; i < throughRows.length; i++) {
    const v = trimStr(throughRows[i]?.values?.[fallback.column]);
    if (v === '') continue;
    const pid = throughMap[i];
    if (pid == null) continue;
    if (!valueToPids[v]) valueToPids[v] = new Set();
    if (Array.isArray(pid)) for (const p of pid) valueToPids[v].add(p);
    else valueToPids[v].add(pid);
  }

  const out = {};
  for (let i = 0; i < rows.length; i++) {
    const v = trimStr(rows[i]?.values?.[fallback.column]);
    if (v === '') continue;
    const set = valueToPids[v];
    if (!set || set.size === 0) continue;
    const arr = Array.from(set).sort();
    out[i] = arr.length === 1 ? arr[0] : arr;
  }
  return out;
}

function attribFactRelationship(rows, attributionFor, byId) {
  const out = {};
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const pidSet = new Set();
    for (const side of ['1', '2']) {
      const dom = trimStr(row?.values?.[`domain_concept_id_${side}`]);
      const fid = trimStr(row?.values?.[`fact_id_${side}`]);
      if (dom === '' || fid === '') continue;
      const resolution = resolveDomainConceptId(dom);
      if (!resolution) continue;
      const targetNode = byId[resolution.table];
      if (!targetNode) continue;
      const targetRows = targetNode.data?.rows || [];
      let tgtIdx = -1;
      for (let j = 0; j < targetRows.length; j++) {
        const v = trimStr(targetRows[j]?.values?.[resolution.column]);
        if (v === fid) { tgtIdx = j; break; }
      }
      if (tgtIdx === -1) continue;
      const targetMap = attributionFor(resolution.table);
      const pid = targetMap[tgtIdx];
      if (pid == null) continue;
      if (Array.isArray(pid)) for (const p of pid) pidSet.add(p);
      else pidSet.add(pid);
    }
    if (pidSet.size === 0) continue;
    const arr = Array.from(pidSet).sort();
    out[i] = arr.length === 1 ? arr[0] : arr;
  }
  return out;
}
