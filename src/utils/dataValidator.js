/**
 * Data validator — produces a per-table quality report.
 *
 * Status levels:
 *   ok    (green)  — every row resolves cleanly to ONE patient via the
 *                    declared chain (or the table is "global" by design).
 *   warn  (amber)  — one or more rows fell through to the multi-patient
 *                    fallback (e.g. FILE_ASSET via shared dataset_id). Or
 *                    a FK column references an ID that doesn't exist in
 *                    the target table.
 *   error (red)    — table declares a patient attribution but some rows
 *                    can't be attributed at all (missing required column,
 *                    null FK value where one is expected).
 *
 * Per-issue payload is an array of strings the UI can show on hover.
 * The validator returns a summary as well so the upload-toast can read
 * "M tables have data quality issues" without recomputing.
 */

import { buildPersonIdMap } from './patientAttribution';

function trimStr(v) {
  if (v == null) return '';
  return String(v).trim();
}

/**
 * @param {{nodes: Array<{id, data:{schema, rows}}>}} state
 * @returns {{
 *   perTable: Object<string, {status:'ok'|'warn'|'error', issues:string[],
 *                              counts:{total:number, single:number,
 *                                      multi:number, unattributed:number,
 *                                      brokenFk:number}}>,
 *   summary: {ok:number, warn:number, error:number}
 * }}
 */
export function validateData(state) {
  const personIdByRow = buildPersonIdMap(state);
  const perTable = {};
  const summary = { ok: 0, warn: 0, error: 0 };

  // Index nodes for FK target lookups
  const byId = {};
  for (const n of state.nodes) byId[n.id] = n;

  for (const node of state.nodes) {
    const schema = node.data?.schema;
    const rows = node.data?.rows || [];
    if (!schema) continue;
    const decl = schema.patientAttribution;
    const issues = [];
    const counts = {
      total: rows.length,
      single: 0,
      multi: 0,
      unattributed: 0,
      brokenFk: 0,
    };

    if (!decl) {
      // Schema lacks an attribution declaration — treat as a warn so it's
      // visible to the dev/data-curator. Doesn't break anything.
      perTable[node.id] = {
        status: 'warn',
        issues: ['Schema is missing the `patientAttribution` declaration.'],
        counts,
      };
      summary.warn += 1;
      continue;
    }

    // Patient attribution status
    const attribMap = personIdByRow[node.id] || {};
    if (decl.via === 'global') {
      // Global tables are intentionally not attributed; that's fine.
    } else {
      for (let i = 0; i < rows.length; i++) {
        const v = attribMap[i];
        if (v == null) counts.unattributed += 1;
        else if (Array.isArray(v)) counts.multi += 1;
        else counts.single += 1;
      }
      if (counts.unattributed > 0) {
        issues.push(
          `${counts.unattributed} row(s) have no patient attribution. ` +
          'Likely a missing FK value or broken chain.'
        );
      }
      if (counts.multi > 0) {
        issues.push(
          `${counts.multi} row(s) resolved via the multi-patient fallback ` +
          '(shared FK value). Consider adding a per-patient FK column.'
        );
      }
    }

    // FK resolution — every FK column should have its value resolvable in
    // the target table. We only validate FKs whose target table is actually
    // LOADED in the current state; FKs pointing at tables the user chose not
    // to include (e.g. VISIT_DETAIL when only case_clinical_file is loaded) are
    // skipped silently, not flagged. Empty FK values are also fine.
    for (const col of schema.columns) {
      if (!col.fk) continue;
      const targetNode = byId[col.fk.table];
      if (!targetNode) continue; // target table not loaded — out of scope
      const targetCol = col.fk.column;
      const targetRows = targetNode.data?.rows || [];
      const known = new Set();
      for (const r of targetRows) {
        const v = trimStr(r?.values?.[targetCol]);
        if (v !== '') known.add(v);
      }
      let broken = 0;
      for (const r of rows) {
        const v = trimStr(r?.values?.[col.name]);
        if (v === '') continue;
        if (!known.has(v)) broken += 1;
      }
      if (broken > 0) {
        counts.brokenFk += broken;
        issues.push(
          `${broken} row(s) have unresolved "${col.name}" → ` +
          `${col.fk.table}.${targetCol} reference(s).`
        );
      }
    }

    // Decide overall status
    let status;
    if (counts.unattributed > 0 || counts.brokenFk > 0) status = 'error';
    else if (counts.multi > 0 || issues.length > 0) status = 'warn';
    else status = 'ok';

    perTable[node.id] = { status, issues, counts };
    summary[status] += 1;
  }

  return { perTable, summary };
}

/**
 * Tiny stable string fingerprint of the per-table status portion of a
 * report. Used by callers to memoize-equality-check report comparisons
 * without doing deep diffs of the issues arrays.
 */
export function reportStatusFingerprint(report) {
  if (!report?.perTable) return '';
  const keys = Object.keys(report.perTable).sort();
  return keys.map((k) => `${k}:${report.perTable[k].status}`).join('|');
}
