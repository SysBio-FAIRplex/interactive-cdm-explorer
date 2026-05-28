/**
 * coverage.js — pure helpers shared between the Coverage tab and its tests.
 *
 * The dashboard's notion of "coverage" is two things:
 *   1) Patient × table heatmap: per-cell, the fraction of that table's
 *      defined columns that were populated for that patient (averaged
 *      across the patient's rows in that table).
 *   2) Field-level coverage: per-table, for each defined column, the
 *      fraction of all loaded rows in that table that have a populated value.
 */

/**
 * @param {*} v
 * @returns {boolean} true if v is considered a populated cell value
 */
export function isPopulated(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string' && v.trim() === '') return false;
  return true;
}

/**
 * Group all rows from rawTableData by person_id, with transitive attribution
 * for tables that link to the patient indirectly:
 *
 *   - ASSAY rows have no person_id; attributed via
 *     `specimen_id → SPECIMEN.person_id`.
 *   - FILE_ASSET rows have no person_id; attributed via `dataset_id`
 *     shared with one of the patient's ASSAY rows.
 *
 * Rows that can't be attributed to any patient (e.g., CDM_SOURCE rows whose
 * dataset isn't referenced by any patient's ASSAY) are placed into a
 * synthetic `__global__` bucket that callers can choose to ignore.
 *
 * Optional `labels`: a map of `person_id → display label` that the loader
 * can supply (e.g., derived from filenames like "person_01_AD1"). If not
 * provided, the person_id itself is used as the label.
 *
 * @param {Object<string, Array<{values: Object}>>} rawTableData
 * @param {Object<string, string>} [labels]
 * @returns {Array<{ id: string, label: string, rowsByTable: Object<string, Array<Object>> }>}
 */
export function groupByPerson(rawTableData, labels) {
  if (!rawTableData) return [];
  const byPid = {};

  // Pass 1 — direct person_id attribution. ASSAY and FILE_ASSET are
  // intentionally skipped here because they're attributed transitively in
  // passes 2 and 3 below; adding them to __global__ here would double-count.
  const DEFERRED = new Set(['ASSAY', 'FILE_ASSET']);
  for (const [tableName, rows] of Object.entries(rawTableData)) {
    if (DEFERRED.has(tableName)) continue;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || !row.values) continue;
      const pidRaw = row.values.person_id;
      const pid = pidRaw != null && String(pidRaw).trim() !== '' ? String(pidRaw).trim() : '__global__';
      if (!byPid[pid]) byPid[pid] = { id: pid, label: labels?.[pid] || pid, rowsByTable: {} };
      if (!byPid[pid].rowsByTable[tableName]) byPid[pid].rowsByTable[tableName] = [];
      byPid[pid].rowsByTable[tableName].push(row.values);
    }
  }

  // Pass 2 — ASSAY rows: walk specimen_id → SPECIMEN.person_id.
  const assayRows = (rawTableData.ASSAY || []).map((r) => r?.values).filter(Boolean);
  if (assayRows.length > 0) {
    const specToPerson = {};
    for (const [pid, p] of Object.entries(byPid)) {
      if (pid === '__global__') continue;
      for (const s of p.rowsByTable.SPECIMEN || []) {
        const sid = s.specimen_id;
        if (sid != null && String(sid).trim() !== '') {
          specToPerson[String(sid).trim()] = pid;
        }
      }
    }
    for (const a of assayRows) {
      const sid = a.specimen_id;
      const pid = sid != null ? specToPerson[String(sid).trim()] : null;
      const bucket = pid || '__global__';
      if (!byPid[bucket]) byPid[bucket] = { id: bucket, label: labels?.[bucket] || bucket, rowsByTable: {} };
      if (!byPid[bucket].rowsByTable.ASSAY) byPid[bucket].rowsByTable.ASSAY = [];
      byPid[bucket].rowsByTable.ASSAY.push(a);
    }
  }

  // Pass 3 — FILE_ASSET rows: attribute via dataset_id shared with patient's ASSAY rows.
  const fileRows = (rawTableData.FILE_ASSET || []).map((r) => r?.values).filter(Boolean);
  if (fileRows.length > 0) {
    const dsToPersons = {};
    for (const [pid, p] of Object.entries(byPid)) {
      if (pid === '__global__') continue;
      for (const a of p.rowsByTable.ASSAY || []) {
        const ds = a.dataset_id;
        if (ds != null && String(ds).trim() !== '') {
          const k = String(ds).trim();
          if (!dsToPersons[k]) dsToPersons[k] = new Set();
          dsToPersons[k].add(pid);
        }
      }
    }
    for (const f of fileRows) {
      const ds = f.dataset_id;
      const pids = ds != null ? dsToPersons[String(ds).trim()] : null;
      if (pids && pids.size > 0) {
        for (const pid of pids) {
          if (!byPid[pid]) byPid[pid] = { id: pid, label: labels?.[pid] || pid, rowsByTable: {} };
          if (!byPid[pid].rowsByTable.FILE_ASSET) byPid[pid].rowsByTable.FILE_ASSET = [];
          byPid[pid].rowsByTable.FILE_ASSET.push(f);
        }
      } else {
        if (!byPid.__global__) byPid.__global__ = { id: '__global__', label: 'global', rowsByTable: {} };
        if (!byPid.__global__.rowsByTable.FILE_ASSET) byPid.__global__.rowsByTable.FILE_ASSET = [];
        byPid.__global__.rowsByTable.FILE_ASSET.push(f);
      }
    }
  }

  return Object.values(byPid).sort((a, b) =>
    a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' })
  );
}

/**
 * Compute the coverage fraction for one patient × one table.
 *
 * @param {Array<Object>} rows
 * @param {{columns: Array<{name: string}>}} schema
 * @returns {{ frac: number, populatedColumns: Set<string>, definedCount: number }}
 */
export function cellCoverage(rows, schema) {
  const populatedColumns = new Set();
  if (!rows || rows.length === 0 || !schema) {
    return { frac: 0, populatedColumns, definedCount: schema?.columns?.length ?? 0 };
  }
  for (const r of rows) {
    if (!r) continue;
    for (const [k, v] of Object.entries(r)) {
      if (isPopulated(v)) populatedColumns.add(k);
    }
  }
  const definedCount = schema.columns.length;
  const frac = definedCount > 0 ? populatedColumns.size / definedCount : 0;
  return { frac, populatedColumns, definedCount };
}

/**
 * Map a coverage fraction to a CSS color string.
 */
export function heatColor(frac) {
  if (frac === 0) return '#f4f4f4';
  if (frac <= 0.25) return '#e7f0fa';
  if (frac <= 0.5) return '#a9c9e8';
  if (frac <= 0.75) return '#5a9bd4';
  return '#0d63b5';
}

/**
 * Field-level coverage for one table: per-column population count + percent
 * across all rows in that table (across all patients).
 *
 * @param {Array<Object>} allRows
 * @param {{columns: Array<{name: string, type?: string, fk?: Object}>}} schema
 * @returns {Array<{ name: string, type?: string, fk?: Object, filled: number, total: number, pct: number }>}
 */
export function fieldCoverage(allRows, schema) {
  if (!schema || !Array.isArray(schema.columns)) return [];
  const total = allRows ? allRows.length : 0;
  return schema.columns.map((c) => {
    let filled = 0;
    if (total > 0) {
      for (const r of allRows) {
        if (r && isPopulated(r[c.name])) filled += 1;
      }
    }
    return {
      name: c.name,
      type: c.type,
      fk: c.fk || null,
      filled,
      total,
      pct: total > 0 ? filled / total : 0,
    };
  });
}

/**
 * Top-line summary stats for the Coverage header strip.
 *
 * @param {Array<{ id: string, rowsByTable: Object<string, Array> }>} patients
 * @param {Object<string, {columns: Array}>} tableDefs
 * @returns {{ patientCount: number, tableDefinedCount: number, tableWithDataCount: number, totalRows: number }}
 */
export function coverageSummary(patients, tableDefs) {
  const tablesWithData = new Set();
  let totalRows = 0;
  for (const p of patients) {
    for (const [t, rs] of Object.entries(p.rowsByTable)) {
      if (rs.length > 0) tablesWithData.add(t);
      totalRows += rs.length;
    }
  }
  return {
    patientCount: patients.length,
    tableDefinedCount: Object.keys(tableDefs || {}).length,
    tableWithDataCount: tablesWithData.size,
    totalRows,
  };
}
