import { useMemo, useState } from 'react';
import { tableDefs } from '../../utils/schemaLoader';
import {
  groupByPerson,
  cellCoverage,
  heatColor,
  fieldCoverage,
  coverageSummary,
  isPopulated,
} from '../../utils/coverage';
import { getConceptName } from '../../utils/conceptResolver';

/**
 * Coverage tab — patient × table heatmap + per-table field-level coverage.
 *
 * Reads from app-level rawTableData (independent of the ERD canvas).
 * Respects personActions: any patient flagged 'remove' is omitted from the
 * heatmap and from the rolled-up field-coverage counts.
 */

function StatCard({ value, label }) {
  return (
    <div className="flex-shrink-0">
      <div className="text-2xl font-semibold text-gray-900">{value.toLocaleString()}</div>
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
    </div>
  );
}

function CellDetailModal({ open, onClose, patient, table, schema, rows }) {
  if (!open || !patient) return null;

  // Per-column population summary across this patient's rows in this table.
  const populated = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (isPopulated(v)) populated[k] = (populated[k] || 0) + 1;
    }
  }
  const cols = schema ? schema.columns.map((c) => c.name) : Object.keys(populated);

  return (
    <div
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-[100] p-6"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-lg shadow-2xl max-w-3xl w-full max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-gray-200 px-5 py-3 flex items-center justify-between sticky top-0 bg-white">
          <div>
            <div className="text-sm font-semibold text-gray-800">
              {patient.label} · {table}
            </div>
            <div className="text-xs text-gray-500">{rows.length} row{rows.length === 1 ? '' : 's'}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-gray-800 text-sm border border-gray-200 rounded px-2 py-0.5"
          >
            Close
          </button>
        </div>

        <div className="p-5">
          <h4 className="text-xs uppercase tracking-wide text-gray-500 mb-2">Column population</h4>
          <table className="w-full text-xs mb-5">
            <tbody>
              {cols.map((c) => (
                <tr key={c} className="border-b border-gray-100 last:border-0">
                  <td className="font-mono py-1 text-gray-700">{c}</td>
                  <td className="text-right py-1 text-gray-600 w-24">
                    {populated[c] ? `${populated[c]}/${rows.length}` : <span className="text-gray-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h4 className="text-xs uppercase tracking-wide text-gray-500 mb-2">Rows</h4>
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={i} className="border border-gray-200 rounded p-3 text-xs bg-gray-50">
                <div className="font-semibold text-gray-600 mb-1">Row {i + 1}</div>
                {Object.entries(r)
                  .filter(([, v]) => isPopulated(v))
                  .map(([k, v]) => {
                    const isConceptCol = k.endsWith('_concept_id');
                    const name = isConceptCol ? getConceptName(v) : null;
                    return (
                      <div key={k} className="flex gap-3">
                        <span className="font-mono text-gray-500 w-48 shrink-0">{k}</span>
                        <span className="font-mono text-gray-800">
                          {String(v)}
                          {name && <span className="text-gray-500"> ({name})</span>}
                        </span>
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Heatmap({ patients, tableOrder, onCellClick }) {
  return (
    <div className="overflow-auto border border-gray-200 rounded max-h-[640px]">
      <table className="border-collapse text-[11px]">
        <thead>
          <tr>
            <th className="sticky left-0 top-0 z-20 bg-white border-b border-r border-gray-200 px-2 py-1 text-left min-w-[140px]">
              Patient
            </th>
            {tableOrder.map((t) => (
              <th
                key={t}
                className="sticky top-0 z-10 bg-white border-b border-gray-200 align-bottom px-1 font-medium text-[10.5px]"
                style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: 130, whiteSpace: 'nowrap' }}
              >
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {patients.map((p) => (
            <tr key={p.id}>
              <th className="sticky left-0 z-10 bg-white border-r border-gray-100 px-2 py-1 text-left font-mono text-[11px] text-gray-700 min-w-[140px]">
                {p.label}
              </th>
              {tableOrder.map((t) => {
                const rows = p.rowsByTable[t] || [];
                const schema = tableDefs[t];
                if (rows.length === 0) {
                  return (
                    <td
                      key={t}
                      className="border border-[#f3f3f3] w-[26px] h-[22px]"
                      style={{
                        background: '#f4f4f4',
                        backgroundImage:
                          'repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(0,0,0,0.04) 3px, rgba(0,0,0,0.04) 4px)',
                      }}
                      title={`${p.label} · ${t} · 0 rows`}
                    />
                  );
                }
                const { frac, populatedColumns, definedCount } = cellCoverage(rows, schema);
                const bg = heatColor(frac);
                return (
                  <td
                    key={t}
                    className="border border-[#f3f3f3] w-[26px] h-[22px] text-center cursor-pointer text-[9.5px]"
                    style={{ background: bg, color: 'rgba(0,0,0,0.55)' }}
                    title={`${p.label} · ${t} · ${rows.length} row${rows.length === 1 ? '' : 's'} · ${populatedColumns.size}/${definedCount} cols (${Math.round(frac * 100)}%)`}
                    onClick={() => onCellClick(p, t, rows, schema)}
                  >
                    {rows.length}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend() {
  const swatches = [
    { color: '#f4f4f4', label: '0 rows' },
    { color: '#e7f0fa', label: '1–25%' },
    { color: '#a9c9e8', label: '26–50%' },
    { color: '#5a9bd4', label: '51–75%' },
    { color: '#0d63b5', label: '76–100%' },
  ];
  return (
    <div className="flex items-center gap-3 mb-3 text-[11px] text-gray-500">
      {swatches.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 border border-gray-200 rounded-sm" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function FieldCoverageTable({ tableName, rows, schema }) {
  const [open, setOpen] = useState(false);
  const cols = useMemo(() => fieldCoverage(rows, schema), [rows, schema]);
  const populatedColumns = useMemo(() => cols.filter((c) => c.filled > 0).length, [cols]);
  const definedCount = schema?.columns?.length || 0;

  return (
    <div className="border border-gray-200 rounded mb-3">
      <button
        type="button"
        className="w-full text-left px-4 py-2 flex items-center gap-2 hover:bg-gray-50 text-sm"
        onClick={() => setOpen(!open)}
      >
        <span className="text-gray-400 w-3">{open ? '▼' : '▶'}</span>
        <strong className="font-mono">{tableName}</strong>
        <span className="text-gray-500 text-xs">
          · {rows.length} row{rows.length === 1 ? '' : 's'} · {populatedColumns}/{definedCount} columns ever populated
          ({definedCount > 0 ? Math.round((100 * populatedColumns) / definedCount) : 0}%)
        </span>
      </button>
      {open && (
        <table className="w-full text-xs border-t border-gray-100">
          <thead>
            <tr className="bg-gray-50 text-gray-500 uppercase text-[10px] tracking-wide">
              <th className="text-left px-4 py-1.5">Column</th>
              <th className="text-left px-2 py-1.5">Type</th>
              <th className="text-left px-2 py-1.5">FK</th>
              <th className="text-left px-2 py-1.5 w-[200px]">Population</th>
              <th className="text-right px-4 py-1.5">%</th>
            </tr>
          </thead>
          <tbody>
            {cols.map((c) => (
              <tr key={c.name} className="border-t border-gray-100">
                <td className="font-mono text-gray-800 px-4 py-1">{c.name}</td>
                <td className="text-gray-500 px-2 py-1">{c.type || ''}</td>
                <td className="text-gray-500 px-2 py-1">
                  {c.fk ? <span className="text-blue-600">→ {c.fk.table}.{c.fk.column}</span> : ''}
                </td>
                <td className="px-2 py-1">
                  <div className="inline-block w-[160px] h-2 bg-gray-100 rounded-sm relative align-middle mr-2">
                    <div
                      className="absolute left-0 top-0 h-full bg-blue-600 rounded-sm"
                      style={{ width: `${Math.round(c.pct * 100)}%` }}
                    />
                  </div>
                  <span className="text-gray-500 text-[11px]">{c.filled}/{c.total}</span>
                </td>
                <td className="text-right px-4 py-1 text-gray-700 font-mono">{Math.round(c.pct * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function CoverageTab({ rawTableData, patientLabels }) {
  // Group rows by patient (with transitive attribution for ASSAY / FILE_ASSET)
  const allPatients = useMemo(
    () => groupByPerson(rawTableData, patientLabels),
    [rawTableData, patientLabels]
  );

  // The Coverage tab is a global view of the full dataset. It deliberately
  // ignores the ERD canvas's Patients toggle (personActions) — that toggle
  // is a canvas-level filter, not an app-wide one. The synthetic __global__
  // bucket (rows with no person_id) is still skipped.
  const patients = useMemo(
    () => allPatients.filter((p) => p.id !== '__global__'),
    [allPatients]
  );

  const tableOrder = useMemo(() => Object.keys(tableDefs).sort(), []);
  const summary = useMemo(() => coverageSummary(patients, tableDefs), [patients]);

  // Aggregate rows per table (across the visible patients) for field coverage.
  const rowsByTable = useMemo(() => {
    const out = {};
    for (const p of patients) {
      for (const [t, rs] of Object.entries(p.rowsByTable)) {
        if (!out[t]) out[t] = [];
        for (const r of rs) out[t].push(r);
      }
    }
    return out;
  }, [patients]);

  const [detail, setDetail] = useState(null);
  const openCell = (p, t, rows, schema) => setDetail({ patient: p, table: t, rows, schema });
  const closeCell = () => setDetail(null);

  if (patients.length === 0) {
    return (
      <div className="max-w-5xl mx-auto p-8 text-sm text-gray-500">
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Coverage</h2>
        <p>
          No patient data is loaded. The bundled dataset auto-loads on startup;
          if it doesn't appear, check the load status in the header.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto p-6">
      <header className="mb-4">
        <h2 className="text-xl font-semibold text-gray-800">Coverage matrix — patients × tables</h2>
        <p className="text-sm text-gray-500 mt-1">
          Each cell shows what fraction of that table's defined columns are populated for that patient.
          Pale = patient has rows but few columns filled; dark = column-rich; gray hatching = no rows.
          Click any cell to see the row contents.
        </p>
      </header>

      <div className="flex gap-8 mb-5 px-1">
        <StatCard value={summary.patientCount} label="Patients" />
        <StatCard value={summary.tableDefinedCount} label="Tables defined" />
        <StatCard value={summary.tableWithDataCount} label="Tables with data" />
        <StatCard value={summary.totalRows} label="Total rows" />
      </div>

      <Legend />
      <Heatmap patients={patients} tableOrder={tableOrder} onCellClick={openCell} />

      <section className="mt-8">
        <h3 className="text-base font-semibold text-gray-800 mb-1">Field-level coverage (per OMOP table)</h3>
        <p className="text-sm text-gray-500 mb-4">
          For each table with at least one row, the fraction of defined columns ever populated and
          the per-column population rate.
        </p>
        {tableOrder.map((t) => {
          const rows = rowsByTable[t] || [];
          if (rows.length === 0) return null;
          return <FieldCoverageTable key={t} tableName={t} rows={rows} schema={tableDefs[t]} />;
        })}
      </section>

      <CellDetailModal
        open={!!detail}
        onClose={closeCell}
        patient={detail?.patient}
        table={detail?.table}
        rows={detail?.rows || []}
        schema={detail?.schema}
      />
    </div>
  );
}
