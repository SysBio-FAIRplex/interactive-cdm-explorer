/**
 * rawTableData — app-level store of loaded patient data.
 *
 * Shape: { [TABLE_NAME]: [{ values: { column: value, ... } }, ...] }
 *
 * This module is intentionally a small, pure helper. The state itself lives in
 * App.jsx's `rawTableData` useState. Future tabs (Coverage, Linkage, Query,
 * Dictionary) will read this directly via props. The ERD canvas continues to
 * derive its visible-table node rows the way it does today; rawTableData is
 * additive and does not change the canvas behavior.
 *
 * Background: DataUpload.jsx normalizes both single-file (JSON/TSV) uploads
 * and folder-of-JSONs uploads into the same shape that this module stores.
 */

/**
 * Merge incoming uploaded data into the existing rawTableData store.
 *
 * Semantics: append. New rows are added to the end of each table's array;
 * existing rows are preserved. We do not deduplicate — the dashboard's
 * convention is that each per-patient JSON contributes its own rows, and any
 * duplicate elimination is a downstream concern (e.g., the Coverage tab
 * computing per-patient coverage, or Query tab applying filters).
 *
 * Both inputs are tolerated as empty/undefined; the result is always an
 * object (possibly empty).
 *
 * @param {Object<string, Array<{values: Object}>>} existing
 * @param {Object<string, Array<{values: Object}>>} incoming
 * @returns {Object<string, Array<{values: Object}>>}
 */
export function mergeRawTableData(existing, incoming) {
  const out = {};
  // copy existing first so insertion order favors known tables
  if (existing && typeof existing === 'object') {
    for (const [table, rows] of Object.entries(existing)) {
      if (!Array.isArray(rows)) continue;
      out[table] = rows.slice();
    }
  }
  if (incoming && typeof incoming === 'object') {
    for (const [table, rows] of Object.entries(incoming)) {
      if (!Array.isArray(rows)) continue;
      if (!out[table]) out[table] = [];
      for (const r of rows) {
        if (r && typeof r === 'object' && r.values && typeof r.values === 'object') {
          out[table].push(r);
        }
      }
    }
  }
  return out;
}

/**
 * Return summary counts for a rawTableData store. Useful for status displays
 * and tests.
 *
 * @param {Object<string, Array>} rawTableData
 * @returns {{ tableCount: number, rowCount: number, byTable: Object<string, number> }}
 */
export function summarizeRawTableData(rawTableData) {
  const byTable = {};
  let rowCount = 0;
  if (rawTableData && typeof rawTableData === 'object') {
    for (const [table, rows] of Object.entries(rawTableData)) {
      if (!Array.isArray(rows)) continue;
      byTable[table] = rows.length;
      rowCount += rows.length;
    }
  }
  return { tableCount: Object.keys(byTable).length, rowCount, byTable };
}
