import { useMemo, useState, useEffect, useRef } from 'react';
import { tableDefs } from '../../utils/schemaLoader';
import { groupByPerson } from '../../utils/coverage';
import { runQuery, compileSql, CANNED_QUERIES } from '../../utils/query';
import { getConceptName } from '../../utils/conceptResolver';

/**
 * Query tab — cohort selection illustrated as logic gates.
 *
 * Two view modes:
 *   - Population (Sankey-style): all patients animate through gates at once,
 *     drop-off visible at each gate.
 *   - Individual: included/excluded patient lists; click one to see their
 *     single trace through each gate (✓ pass / ✗ fail).
 *
 * Gates evaluate in user-input order — a small note explains that this is
 * not necessarily the most selective ordering.
 *
 * Compiled SQL panel at the bottom (collapsible) shows the SQL equivalent
 * the query would compile to against an OMOP store.
 */

// Reasonable default criterion when the user clicks "+ Add criterion".
const BLANK_CRITERION = () => ({
  id: 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
  table: 'CONDITION_OCCURRENCE',
  column: 'condition_concept_id',
  op: '=',
  value: '',
  not: false,
});

const OPS = [
  { value: '=', label: '= equals' },
  { value: 'in', label: 'in (any of)' },
  { value: 'has-row', label: 'has any row' },
  { value: 'is-null', label: 'is empty' },
  { value: '>=', label: '≥' },
  { value: '<=', label: '≤' },
];

// ─── Criterion editor row ────────────────────────────────────────────────────
function CriterionRow({ criterion, tableOptions, onChange, onRemove, isFirst, combineMode }) {
  const cols = tableDefs[criterion.table]?.columns?.map((c) => c.name) || [];
  const needsValue = !['has-row', 'is-null'].includes(criterion.op);
  const needsColumn = criterion.op !== 'has-row';

  return (
    <div className="flex items-center gap-1.5 py-1.5 flex-wrap">
      {!isFirst && (
        <span className="text-[10px] uppercase tracking-wide text-gray-400 font-semibold w-10 text-right">
          {combineMode}
        </span>
      )}
      <label className="flex items-center gap-1 text-[11px] text-gray-500">
        <input
          type="checkbox"
          checked={!!criterion.not}
          onChange={(e) => onChange({ ...criterion, not: e.target.checked })}
        />
        NOT
      </label>
      <select
        value={criterion.table}
        onChange={(e) => onChange({ ...criterion, table: e.target.value, column: '' })}
        className="text-xs px-2 py-1 border border-gray-300 rounded font-mono"
      >
        {tableOptions.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      {needsColumn && (
        <select
          value={criterion.column}
          onChange={(e) => onChange({ ...criterion, column: e.target.value })}
          className="text-xs px-2 py-1 border border-gray-300 rounded font-mono"
        >
          <option value="">— column —</option>
          {cols.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      )}
      <select
        value={criterion.op}
        onChange={(e) => onChange({ ...criterion, op: e.target.value })}
        className="text-xs px-2 py-1 border border-gray-300 rounded"
      >
        {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {needsValue && (
        <input
          type="text"
          value={Array.isArray(criterion.value) ? criterion.value.join(',') : (criterion.value || '')}
          onChange={(e) => {
            const raw = e.target.value;
            const next = criterion.op === 'in' ? raw.split(',').map((s) => s.trim()).filter(Boolean) : raw;
            onChange({ ...criterion, value: next });
          }}
          placeholder={criterion.op === 'in' ? 'val1, val2, …' : 'value'}
          className="text-xs px-2 py-1 border border-gray-300 rounded font-mono"
          style={{ minWidth: 120 }}
        />
      )}
      <button
        type="button"
        onClick={onRemove}
        className="text-xs text-gray-400 hover:text-red-600 px-1"
        title="Remove this criterion"
      >
        ✕
      </button>
    </div>
  );
}

// ─── Sankey / Population view ────────────────────────────────────────────────
function PopulationView({ result, animationMs }) {
  const gates = result.gates;
  const total = result.total;
  const [progress, setProgress] = useState(0); // 0..gates.length, fractional
  const timerRef = useRef(null);

  useEffect(() => {
    setProgress(0);
    if (gates.length === 0) return;
    const stepMs = 50;
    const totalSteps = Math.max(1, Math.round(animationMs / stepMs));
    let s = 0;
    timerRef.current = setInterval(() => {
      s++;
      const p = Math.min(gates.length, (s / totalSteps) * gates.length);
      setProgress(p);
      if (p >= gates.length) clearInterval(timerRef.current);
    }, stepMs);
    return () => clearInterval(timerRef.current);
  }, [gates, animationMs]);

  // Compute survivor count at each gate (cumulative pass).
  // For Population mode we plot "patients still in" after gate i.
  const survivors = useMemo(() => {
    if (gates.length === 0) return [];
    const out = [total];
    // For each gate, count patients that have passed every gate up to (and including) this one.
    for (let i = 0; i < gates.length; i++) {
      let count = 0;
      for (const p of result.perPatient) {
        let ok = true;
        for (let j = 0; j <= i; j++) {
          if (!p.gateResults[j]) { ok = false; break; }
        }
        if (ok) count += 1;
      }
      out.push(count);
    }
    return out;
  }, [gates, result.perPatient, total]);

  if (gates.length === 0) {
    return (
      <div className="text-sm text-gray-500 p-4 border border-gray-200 rounded">
        Add at least one criterion to see the population flow.
      </div>
    );
  }

  // Layout: each gate is a vertical band with: pre-count, gate label, post-count.
  const slotWidth = 200;
  const w = (gates.length + 1) * slotWidth;
  const h = 280;
  const topY = 30;
  const baseY = h - 40;
  const maxBarH = baseY - topY;

  const yForCount = (count) => baseY - (count / Math.max(total, 1)) * maxBarH;

  return (
    <div className="overflow-x-auto border border-gray-200 rounded bg-white">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" style={{ width: w, height: h }}>
        {/* Animated horizontal flow */}
        {survivors.slice(0, -1).map((preCount, i) => {
          const postCount = survivors[i + 1];
          const x1 = i * slotWidth + slotWidth * 0.55;
          const x2 = (i + 1) * slotWidth + slotWidth * 0.45;
          const animatedPostCount = Math.round(preCount + (postCount - preCount) * Math.max(0, Math.min(1, progress - i)));
          const y1 = yForCount(preCount);
          const y2 = yForCount(animatedPostCount);
          const dropCount = preCount - animatedPostCount;
          return (
            <g key={i}>
              {/* Pass flow (top) */}
              <path
                d={`M ${x1} ${y1} L ${x2} ${y2} L ${x2} ${baseY} L ${x1} ${baseY} Z`}
                fill="#2f8a4f"
                opacity={0.65}
              />
              {/* Drop-off (bottom) */}
              {dropCount > 0 && (
                <g>
                  <path
                    d={`M ${x2} ${y2} L ${x2} ${baseY - (dropCount / Math.max(total, 1)) * maxBarH} L ${x2 + 30} ${baseY} L ${x2} ${baseY} Z`}
                    fill="#b3261e"
                    opacity={0.5}
                  />
                  <text x={x2 + 8} y={baseY - 4} fontSize={10} fill="#b3261e">
                    -{dropCount}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Gate columns */}
        {gates.map((g, i) => {
          const x = i * slotWidth + slotWidth * 0.45;
          const xPost = (i + 1) * slotWidth + slotWidth * 0.45;
          const labelTxt = criterionLabel(g.criterion);
          const not = g.criterion.not;
          return (
            <g key={i}>
              <line x1={x + slotWidth * 0.1} y1={topY - 5} x2={x + slotWidth * 0.1} y2={baseY + 5} stroke="#9ca3af" strokeWidth={1} strokeDasharray="2 2" />
              <text x={x + slotWidth * 0.1} y={topY - 10} fontSize={11} textAnchor="middle" fill="#374151" fontWeight={600}>
                {not && <tspan fill="#b3261e">NOT </tspan>}
                Gate {i + 1}
              </text>
              <text x={x + slotWidth * 0.1} y={topY + 6} fontSize={10} textAnchor="middle" fill="#6b7280">
                {labelTxt}
              </text>
            </g>
          );
        })}

        {/* Survivor counts under each column */}
        {survivors.map((c, i) => {
          const x = i * slotWidth + slotWidth * 0.45;
          return (
            <g key={i}>
              <text x={x + slotWidth * 0.1} y={baseY + 22} fontSize={12} textAnchor="middle" fill="#0d63b5" fontWeight={700}>
                {i === 0 ? `${c}` : `${Math.round(c + (survivors[i] - c) * Math.max(0, Math.min(1, progress - (i - 1))))}`}
              </text>
              <text x={x + slotWidth * 0.1} y={baseY + 34} fontSize={9} textAnchor="middle" fill="#6b7280">
                {i === 0 ? 'in pool' : 'still in'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ─── Individual / per-patient view ──────────────────────────────────────────
function IndividualView({ result, patientLabels }) {
  const [selectedId, setSelectedId] = useState(null);

  const all = result.perPatient;
  const included = all.filter((r) => r.included);
  const excluded = all.filter((r) => !r.included);
  const selected = all.find((r) => r.patient.id === selectedId) || all[0];

  return (
    <div className="grid grid-cols-[260px_1fr] gap-4">
      <div className="border border-gray-200 rounded overflow-hidden">
        <div className="px-3 py-2 bg-green-50 text-green-800 text-xs font-semibold border-b border-green-100">
          Included · {included.length}
        </div>
        <div className="max-h-[180px] overflow-y-auto">
          {included.map((r) => (
            <PatientItem key={r.patient.id} entry={r} labels={patientLabels} selected={selected?.patient?.id === r.patient.id} onClick={() => setSelectedId(r.patient.id)} />
          ))}
          {included.length === 0 && <div className="text-xs text-gray-400 px-3 py-2">none</div>}
        </div>
        <div className="px-3 py-2 bg-red-50 text-red-800 text-xs font-semibold border-y border-red-100">
          Excluded · {excluded.length}
        </div>
        <div className="max-h-[260px] overflow-y-auto">
          {excluded.map((r) => (
            <PatientItem key={r.patient.id} entry={r} labels={patientLabels} selected={selected?.patient?.id === r.patient.id} onClick={() => setSelectedId(r.patient.id)} />
          ))}
          {excluded.length === 0 && <div className="text-xs text-gray-400 px-3 py-2">none</div>}
        </div>
      </div>

      <div className="border border-gray-200 rounded p-4">
        {!selected && (
          <div className="text-sm text-gray-500">Pick a patient from the left to see their gate trace.</div>
        )}
        {selected && (
          <>
            <div className="flex items-baseline gap-2 mb-3">
              <span className="text-base font-semibold text-gray-800">
                {patientLabels?.[selected.patient.id] || selected.patient.label}
              </span>
              <span className="text-xs text-gray-400 font-mono">person_id {selected.patient.id}</span>
              <span className={`ml-auto text-xs font-semibold ${selected.included ? 'text-green-700' : 'text-red-700'}`}>
                {selected.included ? '✓ INCLUDED' : '✗ EXCLUDED'}
              </span>
            </div>
            <ol className="space-y-2">
              {result.gates.map((g, i) => {
                const pass = selected.gateResults[i];
                return (
                  <li key={i} className="flex items-center gap-3 text-sm">
                    <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${pass ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {pass ? '✓' : '✗'}
                    </span>
                    <span className="font-mono text-xs text-gray-500">Gate {i + 1}.</span>
                    <span className="text-gray-700">{criterionLabel(g.criterion)}</span>
                  </li>
                );
              })}
              {result.gates.length === 0 && (
                <li className="text-xs text-gray-400">No criteria — every patient passes by default.</li>
              )}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function PatientItem({ entry, labels, selected, onClick }) {
  const label = labels?.[entry.patient.id] || entry.patient.label;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full text-left px-3 py-1.5 text-xs font-mono border-b border-gray-50 hover:bg-gray-50 ${
        selected ? 'bg-blue-50 text-blue-800 font-semibold' : 'text-gray-700'
      }`}
    >
      {label}
      {label !== entry.patient.id && (
        <span className="text-[10px] text-gray-400 font-sans ml-1">({entry.patient.id})</span>
      )}
    </button>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function criterionLabel(c) {
  if (!c) return '';
  if (c.op === 'has-row') return `${c.table} has any row`;
  if (c.op === 'is-null') return `${c.table}.${c.column} is empty`;
  const v = Array.isArray(c.value) ? c.value.join(', ') : c.value;
  const name = !Array.isArray(c.value) && /_concept_id$/.test(c.column || '') ? getConceptName(v) : null;
  const valTxt = name ? `${v} (${name})` : v;
  const opTxt = c.op === 'in' ? 'in' : c.op;
  return `${c.table}.${c.column} ${opTxt} ${valTxt}`;
}

// ─── Main tab ────────────────────────────────────────────────────────────────
export default function QueryTab({ rawTableData, patientLabels }) {
  const tableOptions = useMemo(() => Object.keys(tableDefs).sort(), []);
  const patients = useMemo(() => {
    const all = groupByPerson(rawTableData, patientLabels);
    return all.filter((p) => p.id !== '__global__');
  }, [rawTableData, patientLabels]);

  const [criteria, setCriteria] = useState([]);
  const [combineMode, setCombineMode] = useState('AND');
  const [mode] = useState('individual'); // 'individual' only — Sankey/population view was disabled (see note in render block)
  const [sqlOpen, setSqlOpen] = useState(false);

  const result = useMemo(() => runQuery(patients, criteria, combineMode), [patients, criteria, combineMode]);
  const sql = useMemo(() => compileSql(criteria, combineMode), [criteria, combineMode]);

  const updateCriterion = (idx, next) => {
    setCriteria((prev) => prev.map((c, i) => (i === idx ? next : c)));
  };
  const removeCriterion = (idx) => {
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  };
  const addCriterion = () => setCriteria((prev) => [...prev, BLANK_CRITERION()]);
  const clear = () => setCriteria([]);
  const applyCanned = (q) => {
    setCriteria(q.criteria.map((c) => ({ ...c, id: c.id + '-' + Math.random().toString(36).slice(2, 6) })));
    setCombineMode(q.combineMode || 'AND');
  };

  return (
    <div className="max-w-[1500px] mx-auto p-6">
      <header className="mb-4">
        <h2 className="text-xl font-semibold text-gray-800">Query simulator — cohort selection</h2>
        <p className="text-sm text-gray-500 mt-1">
          Build a query and see how patients flow through the gates. Gates are evaluated in the
          order you add them — that ordering is shown to you, but is not necessarily the most
          selective sequence.
        </p>
      </header>

      <section className="bg-white border border-gray-200 rounded p-4 mb-4">
        <div className="text-xs uppercase tracking-wide text-gray-500 mb-2">Canned queries</div>
        <div className="flex flex-wrap gap-1.5 mb-4">
          {CANNED_QUERIES.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => applyCanned(q)}
              className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-full px-3 py-1"
            >
              {q.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 mb-2 text-xs text-gray-600 p-2 bg-gray-50 border border-gray-100 rounded">
          <span>Combine criteria with:</span>
          <label className="inline-flex items-center gap-1">
            <input type="radio" checked={combineMode === 'AND'} onChange={() => setCombineMode('AND')} />
            <strong>AND</strong> (all must match)
          </label>
          <label className="inline-flex items-center gap-1">
            <input type="radio" checked={combineMode === 'OR'} onChange={() => setCombineMode('OR')} />
            <strong>OR</strong> (any may match)
          </label>
          <span className="ml-auto text-gray-400">Per-criterion NOT inverts that individual gate.</span>
        </div>

        <div className="divide-y divide-gray-100">
          {criteria.map((c, i) => (
            <CriterionRow
              key={c.id}
              criterion={c}
              tableOptions={tableOptions}
              onChange={(next) => updateCriterion(i, next)}
              onRemove={() => removeCriterion(i)}
              isFirst={i === 0}
              combineMode={combineMode}
            />
          ))}
          {criteria.length === 0 && (
            <div className="text-xs text-gray-400 py-2">No criteria yet — add one or pick a canned query above.</div>
          )}
        </div>

        <div className="flex items-center gap-2 mt-3">
          <button type="button" onClick={addCriterion} className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded px-3 py-1">
            + Add criterion
          </button>
          <button type="button" onClick={clear} className="text-xs text-gray-500 hover:underline">
            Clear all
          </button>
          <span className="ml-auto text-xs text-gray-500">
            <strong className="text-gray-700">{result.included.length}</strong> of {result.total} patients match
          </span>
        </div>
      </section>

      <section className="mb-4">
        {/* ⚠ DISABLED: Population (Sankey) view was broken/unreadable.
            PopulationView function is still defined above for future fixing.
            The filter results below show what the cohort selection achieves;
            that's the part users actually need.

            To restore: re-add the view-mode <select> and the ternary branch,
            and change `useState('individual')` back to `useState('population')`. */}
        <IndividualView result={result} patientLabels={patientLabels} />
      </section>

      <section className="bg-white border border-gray-200 rounded">
        <button
          type="button"
          onClick={() => setSqlOpen((v) => !v)}
          className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center"
        >
          <span className="w-3 text-gray-400 mr-2">{sqlOpen ? '▼' : '▶'}</span>
          Compiled SQL (would run against an OMOP store)
        </button>
        {sqlOpen && (
          <pre className="bg-gray-900 text-gray-100 text-xs p-4 overflow-x-auto m-0 font-mono leading-relaxed">
{sql}
          </pre>
        )}
      </section>
    </div>
  );
}
