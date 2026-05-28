/**
 * dictionary.js — helpers for the SysBio data dictionary tab.
 *
 * Each TSV row represents a variable from one source study (AMP-AD, AMP-PD,
 * etc.) mapped to an OMOP concept and target table. This module normalizes
 * the raw rows into a more compact internal shape and provides filtering
 * and coverage-classification helpers.
 */

/**
 * Extract the trailing concept_id from an Athena URL or pipe-separated list
 * (e.g., "https://athena.../terms/4234469 | https://athena.../terms/45884169").
 * Returns an array of stringified ids; usually length 1, sometimes more for
 * compound rows.
 */
function extractConceptIds(rawIdsField) {
  if (!rawIdsField) return [];
  const parts = String(rawIdsField).split(/\s*\|\s*/);
  const ids = [];
  for (const p of parts) {
    const m = p.match(/\/(\d+)\s*$/);
    if (m) ids.push(m[1]);
  }
  return ids;
}

/**
 * Split a pipe-separated value (`Foo | Bar`) into a clean array.
 */
function splitPiped(s) {
  if (!s) return [];
  return String(s).split(/\s*\|\s*/).map((x) => x.trim()).filter(Boolean);
}

/**
 * Normalize a raw TSV dictionary row into the internal shape consumed by
 * the Dictionary tab.
 *
 * @param {Object<string, string>} raw - one row from tsvParser.parseTSV
 * @returns {{
 *   source: string,
 *   variable: string,
 *   description: string,
 *   targetTable: string,
 *   conceptIds: string[],
 *   conceptNames: string[],
 *   vocabularies: string[],
 *   classes: string[],
 *   vocabCode: string,
 *   raw: Object
 * }}
 */
export function normalizeRow(raw) {
  return {
    source: (raw['Source(s)'] || '').trim(),
    variable: (raw.Source_AMP_Variable || '').trim(),
    description: (raw.AMP_Variable_Description || '').trim(),
    targetTable: (raw.Table_Linkage || '').trim(),
    conceptIds: extractConceptIds(raw.OMOP_Concept_ID),
    conceptNames: splitPiped(raw.OMOP_Concept_Name),
    vocabularies: splitPiped(raw.OMOP_Vocab),
    classes: splitPiped(raw.OMOP_Concept_Class),
    vocabCode: (raw.vocab_concept_code || '').trim(),
    raw,
  };
}

/**
 * Compute the unique values of a property across the normalized dictionary.
 * Used to populate filter dropdowns.
 */
export function uniqueValues(rows, key) {
  const set = new Set();
  for (const r of rows) {
    const v = r[key];
    if (Array.isArray(v)) {
      for (const x of v) if (x) set.add(x);
    } else if (v) {
      set.add(v);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Map an OMOP domain name (as it appears in the dictionary's `Table_Linkage`
 * column) to the OMOP CDM table(s) where that domain's concepts live.
 * Compound values like "Measurement | Observation" are handled by the
 * caller's `domainToTables` helper.
 */
const DOMAIN_TO_TABLE = {
  // Direct domain → table mappings
  'Observation': ['OBSERVATION'],
  'Measurement': ['MEASUREMENT'],
  'Condition': ['CONDITION_OCCURRENCE'],
  'Procedure': ['PROCEDURE_OCCURRENCE'],
  'Specimen': ['SPECIMEN'],
  'Note': ['NOTE'],
  'Visit': ['VISIT_OCCURRENCE'],
  'Episode': ['EPISODE'],
  'Death': ['DEATH'],
  'Drug': ['DRUG_EXPOSURE'], // not in case_clinical_file → will land as gap
  'Device': ['DEVICE_EXPOSURE'], // ditto
  'Metadata': ['METADATA'],
  // Qualifier / value / metadata domains — used as *_concept_id values
  // inside other tables, not as a table's own concept_id column. Best-effort
  // map to the table most likely to host them.
  'Meas Value': ['MEASUREMENT'],
  'Spec Anatomic Site': ['SPECIMEN'],
  'Unit': ['MEASUREMENT'],
  'Gender': ['PERSON'],
  'Race': ['PERSON'],
  'Ethnicity': ['PERSON'],
  'Type Concept': [], // ambiguous — any *_type_concept_id column
};

/**
 * Resolve a dictionary `Table_Linkage` cell (which may be a single domain or
 * a pipe-separated list like "Measurement | Observation") to the set of
 * OMOP table names where those concepts could live.
 *
 * If the value already matches a known table name (e.g. "OBSERVATION"), it's
 * returned as-is.
 *
 * @param {string} raw
 * @param {Object<string, Object>} tableDefs - so we recognize raw table names
 * @returns {string[]}
 */
export function domainToTables(raw, tableDefs) {
  if (!raw) return [];
  const parts = String(raw).split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  const out = new Set();
  for (const p of parts) {
    // Already a known table name? Keep as-is.
    if (tableDefs && tableDefs[p]) {
      out.add(p);
      continue;
    }
    const mapped = DOMAIN_TO_TABLE[p];
    if (mapped) for (const t of mapped) out.add(t);
  }
  return Array.from(out);
}

/**
 * Classify each dictionary row as 'present' (any candidate table has loaded
 * data) / 'schema' (any candidate table is defined in schemas but empty) /
 * 'gap' (Table_Linkage maps to no recognized table).
 *
 * @param {Array} rows - normalized rows
 * @param {Object<string, Object>} tableDefs - the schemas map
 * @param {Object<string, Array>} rawTableData
 * @returns {string[]} same length as rows, each entry 'present'|'schema'|'gap'
 */
export function classifyCoverage(rows, tableDefs, rawTableData) {
  const tableExists = new Set(Object.keys(tableDefs || {}));
  const tableHasData = new Set();
  for (const [t, rs] of Object.entries(rawTableData || {})) {
    if (Array.isArray(rs) && rs.length > 0) tableHasData.add(t);
  }
  return rows.map((r) => {
    const candidates = domainToTables(r.targetTable, tableDefs);
    if (candidates.length === 0) return 'gap';
    if (candidates.some((t) => tableHasData.has(t))) return 'present';
    if (candidates.some((t) => tableExists.has(t))) return 'schema';
    return 'gap';
  });
}

/**
 * Summary counts for the four header cards: total, present, schema-defined,
 * and gap.
 */
export function dictionarySummary(rows, coverage) {
  const summary = { total: rows.length, present: 0, schema: 0, gap: 0 };
  for (const c of coverage) summary[c] = (summary[c] || 0) + 1;
  return summary;
}

/**
 * Apply text search + dropdown filters to a row list. Returns indices into
 * the original rows array so the caller can sync with the coverage array.
 *
 * @param {Array} rows - normalized rows
 * @param {string[]} coverage - one entry per row from classifyCoverage
 * @param {{ search: string, source: string, table: string, coverage: string }} filters
 * @returns {number[]} matching row indices
 */
export function applyFilters(rows, coverage, filters) {
  const q = (filters.search || '').toLowerCase();
  const indices = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (filters.source && r.source !== filters.source) continue;
    if (filters.table && r.targetTable !== filters.table) continue;
    if (filters.coverage && coverage[i] !== filters.coverage) continue;
    if (q) {
      const haystack = [
        r.variable,
        r.description,
        ...r.conceptNames,
        ...r.conceptIds,
        r.targetTable,
        ...r.vocabularies,
        ...r.classes,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) continue;
    }
    indices.push(i);
  }
  return indices;
}
