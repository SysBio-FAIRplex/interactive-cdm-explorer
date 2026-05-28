/**
 * query.js — cohort-selection logic for the Query tab.
 *
 * A query is a list of criteria evaluated against the loaded rawTableData.
 * Each criterion answers a per-patient question like:
 *   "does this patient have any row in CONDITION_OCCURRENCE where
 *    condition_concept_id = 378419 ?"
 *
 * Criteria are combined with a global AND or OR. Each criterion has an
 * optional NOT that inverts its individual result.
 *
 * Patients are evaluated by walking the gates in the ORDER the user
 * entered them. Each gate emits a per-patient pass/fail. The Population
 * view aggregates these into a Sankey-style dropoff. The Individual view
 * shows one patient's pass/fail at each gate in order.
 *
 * Inputs use the same rawTableData + groupByPerson contract as the
 * Coverage / Linkage tabs.
 */

/**
 * @typedef {Object} Criterion
 * @property {string} id - stable identifier for keying React lists
 * @property {string} table - OMOP table to check
 * @property {string} column - column on that table
 * @property {string} op - one of: '=', 'in', 'has-row', 'is-null', '>=', '<='
 * @property {string|string[]} value - target value(s)
 * @property {boolean} [not] - invert this criterion's result
 */

/**
 * Test a single criterion against one patient's rows.
 *
 * @param {Criterion} c
 * @param {{ rowsByTable: Object<string, Array<Object>> }} patient
 * @returns {{ pass: boolean, matchingRows: Array<{ table: string, rowIdx: number, row: Object }> }}
 */
export function evaluateCriterion(c, patient) {
  const rows = patient?.rowsByTable?.[c.table] || [];

  // 'has-row' — patient must have at least one row in the table; column/value ignored.
  if (c.op === 'has-row') {
    const present = rows.length > 0;
    const pass = c.not ? !present : present;
    const matching = present ? rows.map((row, rowIdx) => ({ table: c.table, rowIdx, row })) : [];
    return { pass, matchingRows: pass ? matching : [] };
  }

  // 'is-null' — patient has at least one row where the named column is null/empty.
  if (c.op === 'is-null') {
    const matching = [];
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i]?.[c.column];
      if (v == null || (typeof v === 'string' && v.trim() === '')) {
        matching.push({ table: c.table, rowIdx: i, row: rows[i] });
      }
    }
    const present = matching.length > 0;
    const pass = c.not ? !present : present;
    return { pass, matchingRows: pass ? matching : [] };
  }

  // Value comparisons. Normalize value(s) to a Set of strings for fast lookup.
  const targets = Array.isArray(c.value) ? c.value : [c.value];
  const targetSet = new Set(targets.map((v) => String(v).trim()));

  const matching = [];
  for (let i = 0; i < rows.length; i++) {
    const cell = rows[i]?.[c.column];
    if (cell == null) continue;
    const cellStr = String(cell).trim();

    let hit = false;
    if (c.op === '=' || c.op === 'in') {
      hit = targetSet.has(cellStr);
    } else if (c.op === '>=') {
      const cellN = Number(cell);
      const tgtN = Number(targets[0]);
      hit = Number.isFinite(cellN) && Number.isFinite(tgtN) && cellN >= tgtN;
    } else if (c.op === '<=') {
      const cellN = Number(cell);
      const tgtN = Number(targets[0]);
      hit = Number.isFinite(cellN) && Number.isFinite(tgtN) && cellN <= tgtN;
    }
    if (hit) matching.push({ table: c.table, rowIdx: i, row: rows[i] });
  }

  const present = matching.length > 0;
  const pass = c.not ? !present : present;
  return { pass, matchingRows: pass ? matching : [] };
}

/**
 * Walk all patients through every gate in order, recording the per-gate
 * pass/fail for each patient. This is the data shape the Sankey + Individual
 * views render from.
 *
 * @param {Array} patients - output of groupByPerson
 * @param {Criterion[]} criteria
 * @param {'AND'|'OR'} combineMode
 * @returns {{
 *   total: number,
 *   gates: Array<{ criterion: Criterion, pass: number, fail: number }>,
 *   perPatient: Array<{ patient: Object, gateResults: boolean[], included: boolean }>,
 *   included: Array<Object>,
 *   excluded: Array<Object>,
 * }}
 */
export function runQuery(patients, criteria, combineMode = 'AND') {
  const list = patients || [];
  const safeCriteria = (criteria || []).filter(
    (c) => c && c.table && (c.op === 'has-row' || c.column)
  );

  const gates = safeCriteria.map((c) => ({ criterion: c, pass: 0, fail: 0 }));
  const perPatient = [];

  for (const patient of list) {
    const gateResults = safeCriteria.map((c) => {
      const { pass } = evaluateCriterion(c, patient);
      return pass;
    });
    // Tally per-gate counts.
    for (let i = 0; i < gates.length; i++) {
      if (gateResults[i]) gates[i].pass += 1;
      else gates[i].fail += 1;
    }
    // Combine.
    let included;
    if (gateResults.length === 0) {
      included = true; // empty query → all patients included
    } else if (combineMode === 'AND') {
      included = gateResults.every(Boolean);
    } else {
      included = gateResults.some(Boolean);
    }
    perPatient.push({ patient, gateResults, included });
  }

  const included = perPatient.filter((p) => p.included).map((p) => p.patient);
  const excluded = perPatient.filter((p) => !p.included).map((p) => p.patient);
  return { total: list.length, gates, perPatient, included, excluded };
}

/**
 * Compile a query into a human-readable SQL equivalent. Generates the SQL
 * that would produce the same patient set when run against an OMOP store.
 * Uses subqueries so each criterion is independent.
 */
export function compileSql(criteria, combineMode = 'AND') {
  const safe = (criteria || []).filter(
    (c) => c && c.table && (c.op === 'has-row' || c.column)
  );
  if (safe.length === 0) {
    return '-- no criteria; would return every patient\nSELECT person_id FROM person;';
  }

  const subqueries = safe.map((c) => {
    let where;
    if (c.op === 'has-row') {
      where = '';
    } else if (c.op === 'is-null') {
      where = ` WHERE ${c.column} IS NULL`;
    } else if (c.op === '=' || c.op === 'in') {
      const targets = Array.isArray(c.value) ? c.value : [c.value];
      if (targets.length === 1) {
        where = ` WHERE ${c.column} = ${formatSqlValue(targets[0])}`;
      } else {
        const list = targets.map(formatSqlValue).join(', ');
        where = ` WHERE ${c.column} IN (${list})`;
      }
    } else if (c.op === '>=') {
      where = ` WHERE ${c.column} >= ${formatSqlValue(c.value)}`;
    } else if (c.op === '<=') {
      where = ` WHERE ${c.column} <= ${formatSqlValue(c.value)}`;
    } else {
      where = '';
    }
    const op = c.not ? 'NOT IN' : 'IN';
    return `person_id ${op} (SELECT person_id FROM ${c.table.toLowerCase()}${where})`;
  });

  const joiner = combineMode === 'AND' ? '\n    AND ' : '\n    OR  ';
  return `SELECT person_id\nFROM person\nWHERE ${subqueries.join(joiner)};`;
}

function formatSqlValue(v) {
  if (v == null) return 'NULL';
  if (typeof v === 'number') return String(v);
  // If purely numeric string, treat as integer literal
  const s = String(v).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  return `'${s.replace(/'/g, "''")}'`;
}

/**
 * A handful of pre-baked queries demonstrating the builder. Each item is a
 * full query spec the QueryTab can apply with one click.
 */
export const CANNED_QUERIES = [
  {
    id: 'ad-cohort',
    label: 'AD cases — any condition row for Alzheimer\'s disease (concept 378419)',
    combineMode: 'AND',
    criteria: [
      { id: 'ad-1', table: 'CONDITION_OCCURRENCE', column: 'condition_concept_id', op: '=', value: '378419' },
    ],
  },
  {
    id: 'pd-cohort',
    label: 'PD cases — any condition row for Parkinson\'s disease (concept 381270)',
    combineMode: 'AND',
    criteria: [
      { id: 'pd-1', table: 'CONDITION_OCCURRENCE', column: 'condition_concept_id', op: '=', value: '381270' },
    ],
  },
  {
    id: 'brain-tissue',
    label: 'Has a brain tissue specimen (concept 4134448)',
    combineMode: 'AND',
    criteria: [
      { id: 'bt-1', table: 'SPECIMEN', column: 'specimen_concept_id', op: '=', value: '4134448' },
    ],
  },
  {
    id: 'ad-with-omics',
    label: 'AD case AND has at least one ASSAY',
    combineMode: 'AND',
    criteria: [
      { id: 'awo-1', table: 'CONDITION_OCCURRENCE', column: 'condition_concept_id', op: '=', value: '378419' },
      { id: 'awo-2', table: 'ASSAY', op: 'has-row' },
    ],
  },
];
