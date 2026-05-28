import { useMemo, useState } from 'react';
import { groupByPerson } from '../../utils/coverage';
import { CHAIN, buildPatientChain, linkageStats } from '../../utils/linkage';

/**
 * Linkage tab — multi-modal omics chain visualization + global FK-resolution stats.
 *
 * Two view modes:
 *   - 'all' (compact): every patient as a small chain row stacked vertically.
 *   - 'one' (detailed): a single patient picked from a dropdown, rendered larger.
 *
 * Honors personActions: 'remove' hides the patient from both rows and stats.
 */

const NODE_W_COMPACT = 168;
const NODE_W_DETAIL = 200;
const NODE_H_COMPACT = 56;
const NODE_H_DETAIL = 86;
const ROW_H_COMPACT = 96;
const ROW_H_DETAIL = 210;

function ChainSvg({ patient, compact }) {
  const chain = useMemo(() => buildPatientChain(patient), [patient]);
  const nodeW = compact ? NODE_W_COMPACT : NODE_W_DETAIL;
  const nodeH = compact ? NODE_H_COMPACT : NODE_H_DETAIL;
  const h = compact ? ROW_H_COMPACT : ROW_H_DETAIL;
  // Make the canvas wide enough that 6 nodes + 7 gaps comfortably fit.
  // Width per slot = nodeW + a fixed inter-node gap (40px). This way long
  // labels like PROCEDURE_OCCURRENCE never overrun.
  const innerGap = 44;
  const w = innerGap + CHAIN.length * (nodeW + innerGap);
  const gap = innerGap;
  // Stop arrows shy of the rectangle so the marker doesn't visually overlap.
  const ARROW_INSET = 9;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" className="w-full bg-white border border-gray-200 rounded">
      <defs>
        <marker id="linkage-arrow-grey" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L6,3 L0,6 z" fill="#9aa3ad" />
        </marker>
        <marker id="linkage-arrow-poly" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L6,3 L0,6 z" fill="#0d63b5" />
        </marker>
      </defs>
      {chain.map((node, i) => {
        const x = gap + i * (nodeW + gap);
        const y = (h - nodeH) / 2;
        const has = node.count > 0;
        const fill = has ? '#d9ecdf' : '#eeeeee';
        const stroke = has ? '#2f8a4f' : '#bbbbbb';
        const textColor = has ? '#2f8a4f' : '#999';
        // Pick a font size that keeps the table name inside the box.
        // PROCEDURE_OCCURRENCE = 20 chars * avg 6.2px/char @ font 10 = ~124px.
        const titleFont = compact ? 10 : 12;
        return (
          <g key={node.table}>
            <rect x={x} y={y} width={nodeW} height={nodeH} rx={4} fill={fill} stroke={stroke} strokeWidth={1.2} />
            <text
              x={x + nodeW / 2}
              y={y + (compact ? 22 : 28)}
              textAnchor="middle"
              fontSize={titleFont}
              fontWeight={600}
              fill={textColor}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {node.table}
            </text>
            <text
              x={x + nodeW / 2}
              y={y + (compact ? 40 : 50)}
              textAnchor="middle"
              fontSize={compact ? 10 : 11}
              fill="#444"
            >
              {node.count} row{node.count === 1 ? '' : 's'}
            </text>
            {!compact && node.edge && !node.edge.informational && (
              <text
                x={x + nodeW / 2}
                y={y + 70}
                textAnchor="middle"
                fontSize={10}
                fill={node.edge.bad ? '#b3261e' : '#6a6a6a'}
              >
                {node.edge.label}: {node.edge.ok} ok{node.edge.bad ? `, ${node.edge.bad} bad` : ''}
              </text>
            )}
            {/* connector arrow to previous */}
            {i > 0 && (
              <line
                x1={x - gap + ARROW_INSET}
                y1={h / 2}
                x2={x - ARROW_INSET}
                y2={h / 2}
                stroke={node.edge?.polymorphic ? '#0d63b5' : '#9aa3ad'}
                strokeWidth={node.edge?.polymorphic ? 2 : 1.5}
                strokeDasharray={node.edge?.polymorphic ? '4 3' : ''}
                markerEnd={`url(#linkage-arrow-${node.edge?.polymorphic ? 'poly' : 'grey'})`}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

function ChainRow({ patient, compact }) {
  // Total rows for this patient across all tables.
  const totalRows = Object.values(patient.rowsByTable).reduce((s, r) => s + r.length, 0);
  // Rows that fall in the 6 chain tables only (what the SVG actually depicts).
  const chainTables = new Set(CHAIN.map((c) => c.table));
  const chainRows = Object.entries(patient.rowsByTable)
    .filter(([t]) => chainTables.has(t))
    .reduce((s, [, r]) => s + r.length, 0);
  const offChainRows = totalRows - chainRows;

  return (
    <div className="grid grid-cols-[180px_1fr] gap-4 items-center py-3 border-b border-dashed border-gray-200 last:border-0">
      <div className="text-sm">
        <div className="font-mono text-gray-800 text-[12px]">{patient.label}</div>
        {patient.label !== patient.id && (
          <div className="text-[10px] text-gray-400 font-mono">person_id {patient.id}</div>
        )}
        <div className="text-[11px] text-gray-500 mt-1">
          <span className="font-semibold text-gray-700">{chainRows}</span> in chain
          {offChainRows > 0 && (
            <span className="text-gray-400"> · {offChainRows} other</span>
          )}
        </div>
      </div>
      <ChainSvg patient={patient} compact={compact} />
    </div>
  );
}

function Badge({ kind, children }) {
  const cls = {
    ok:    'bg-green-100 text-green-700',
    bad:   'bg-red-100 text-red-700',
    warn:  'bg-amber-100 text-amber-700',
    neutral: 'bg-gray-100 text-gray-600',
  }[kind] || 'bg-gray-100 text-gray-600';
  return <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${cls}`}>{children}</span>;
}

function LinkageStatsPanel({ patients }) {
  const stats = useMemo(() => linkageStats(patients), [patients]);
  const total = stats.total;

  return (
    <section className="mt-8">
      <h3 className="text-base font-semibold text-gray-800 mb-1">Global linkage statistics</h3>
      <p className="text-sm text-gray-500 mb-3">
        FK resolution and orphan-row rates across the {total} visible patient{total === 1 ? '' : 's'}.
      </p>
      <div className="border border-gray-200 rounded overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-gray-50 text-gray-500 uppercase text-[10px] tracking-wide">
              <th className="text-left px-4 py-2">Edge</th>
              <th className="text-left px-2 py-2">Intact</th>
              <th className="text-left px-2 py-2">Dangling</th>
              <th className="text-left px-2 py-2">Child missing</th>
            </tr>
          </thead>
          <tbody>
            {stats.directEdges.map((e) => (
              <tr key={`${e.from}-${e.to}`} className="border-t border-gray-100">
                <td className="px-4 py-2">
                  <code>{e.from}</code> → <code>{e.to}</code>{' '}
                  <span className="text-gray-400">(via {e.fkCol})</span>
                </td>
                <td className="px-2 py-2"><Badge kind="ok">{e.intact}/{total}</Badge></td>
                <td className="px-2 py-2"><Badge kind={e.dangling ? 'bad' : 'neutral'}>{e.dangling}/{total}</Badge></td>
                <td className="px-2 py-2"><Badge kind="neutral">{e.missing}/{total}</Badge></td>
              </tr>
            ))}
            <tr className="border-t border-gray-100">
              <td className="px-4 py-2">
                <code>OBSERVATION.observation_event_id</code> → <code>SPECIMEN.specimen_id</code>{' '}
                <span className="text-gray-400">(polymorphic, via <code>obs_event_field_concept_id = 1147049</code>)</span>
              </td>
              <td className="px-2 py-2"><Badge kind="ok">{stats.obsToSpecimenPoly.ok} resolved</Badge></td>
              <td className="px-2 py-2"><Badge kind={stats.obsToSpecimenPoly.dangling ? 'bad' : 'neutral'}>{stats.obsToSpecimenPoly.dangling} dangling</Badge></td>
              <td className="px-2 py-2"><Badge kind="neutral">{stats.obsToSpecimenPoly.total} total</Badge></td>
            </tr>
            <tr className="border-t border-gray-100">
              <td className="px-4 py-2">
                <code>MEASUREMENT 3015746</code> specimen parent-child pairs{' '}
                <span className="text-gray-400">(child = <code>measurement_event_id</code>, parent = <code>value_as_number</code>)</span>
              </td>
              <td className="px-2 py-2"><Badge kind="ok">{stats.specimenPairs.ok} resolved</Badge></td>
              <td className="px-2 py-2"><Badge kind={stats.specimenPairs.bad ? 'bad' : 'neutral'}>{stats.specimenPairs.bad} dangling</Badge></td>
              <td className="px-2 py-2"><Badge kind="neutral">{stats.specimenPairs.total} total</Badge></td>
            </tr>
            <tr className="border-t border-gray-100">
              <td className="px-4 py-2">
                <code>MEASUREMENT.measurement_event_id</code>{' '}
                <span className="text-gray-400">(polymorphic, via <code>meas_event_field_concept_id</code>)</span>
              </td>
              <td className="px-2 py-2"><Badge kind="ok">{stats.measurementPoly.ok} resolved</Badge></td>
              <td className="px-2 py-2"><Badge kind={stats.measurementPoly.dangling ? 'bad' : 'neutral'}>{stats.measurementPoly.dangling} dangling</Badge></td>
              <td className="px-2 py-2">
                <Badge kind="neutral">{stats.measurementPoly.total} total</Badge>
                {stats.measurementPoly.resolverMissing > 0 && (
                  <Badge kind="warn">{stats.measurementPoly.resolverMissing} unmapped resolver</Badge>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function LinkageTab({ rawTableData, patientLabels }) {
  const allPatients = useMemo(
    () => groupByPerson(rawTableData, patientLabels),
    [rawTableData, patientLabels]
  );
  // The Linkage tab is a global view of the full dataset. It deliberately
  // ignores the ERD canvas's Patients toggle (personActions) — that toggle
  // is a canvas-level filter, not an app-wide one.
  const patients = useMemo(
    () => allPatients.filter((p) => p.id !== '__global__'),
    [allPatients]
  );

  const [mode, setMode] = useState('all'); // 'all' | 'one'
  const [picked, setPicked] = useState(null);
  const activePatient = useMemo(() => {
    if (mode !== 'one') return null;
    return patients.find((p) => p.id === picked) || patients[0] || null;
  }, [mode, picked, patients]);

  if (patients.length === 0) {
    return (
      <div className="max-w-5xl mx-auto p-8 text-sm text-gray-500">
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Multi-modal linkage</h2>
        <p>No patient data is loaded.</p>
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto p-6">
      <header className="mb-4">
        <h2 className="text-xl font-semibold text-gray-800">Multi-modal linkage chains</h2>
        <p className="text-sm text-gray-500 mt-1">
          For each patient, the omics linkage chain is{' '}
          <code>VISIT_OCCURRENCE → PROCEDURE_OCCURRENCE → OBSERVATION → SPECIMEN → ASSAY → FILE_ASSET</code>.
          Green = at least one row exists; gray = absent. In detailed mode, edge labels show whether FKs resolve.
        </p>
        <p className="text-[11px] text-gray-400 mt-2">
          Rows are attributed to a patient by <code>person_id</code> directly, except for{' '}
          <strong>ASSAY</strong> rows (linked via <code>specimen_id → SPECIMEN.person_id</code>) and{' '}
          <strong>FILE_ASSET</strong> rows (linked via <code>dataset_id</code> shared with the patient's ASSAY rows).
          "{`in chain`}" counts the rows in these six tables only; "other" counts patient-attributable rows in
          tables not on the omics chain (e.g. CONDITION_OCCURRENCE, MEASUREMENT, DEATH, NOTE).
        </p>
      </header>

      <div className="flex items-center gap-3 mb-4">
        <label className="text-sm text-gray-600">Show:</label>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          className="px-2 py-1 text-sm border border-gray-300 rounded"
        >
          <option value="all">All patients (compact)</option>
          <option value="one">One patient (detailed)</option>
        </select>
        {mode === 'one' && (
          <>
            <label className="text-sm text-gray-600 ml-4">Patient:</label>
            <select
              value={picked || patients[0]?.id || ''}
              onChange={(e) => setPicked(e.target.value)}
              className="px-2 py-1 text-sm border border-gray-300 rounded font-mono"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}{p.label !== p.id ? ` (id ${p.id})` : ''}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <div className="bg-white border border-gray-200 rounded p-4">
        {mode === 'all' ? (
          patients.map((p) => <ChainRow key={p.id} patient={p} compact />)
        ) : activePatient ? (
          <ChainRow patient={activePatient} compact={false} />
        ) : null}
      </div>

      <LinkageStatsPanel patients={patients} />
    </div>
  );
}
