import { useMemo, useState } from 'react';
import { tableDefs } from '../../utils/schemaLoader';
import {
  uniqueValues,
  classifyCoverage,
  dictionarySummary,
  applyFilters,
} from '../../utils/dictionary';

/**
 * Dictionary tab — browse the sysbio data dictionary that maps each AMP
 * source variable to an OMOP concept + target table. Reads from the
 * dictionary loader hook (rows already normalized by `normalizeRow`).
 *
 * Each row's "coverage state" is computed against the loaded rawTableData
 * and the schemas in `schemas/tables/*.json`:
 *   present — target table has at least one row in loaded data
 *   schema  — target table is defined but empty
 *   gap     — target table isn't in the schemas
 */

function SummaryCard({ label, value, tone }) {
  const toneCls = {
    neutral: 'bg-gray-50 text-gray-800 border-gray-200',
    ok: 'bg-green-50 text-green-800 border-green-200',
    warn: 'bg-amber-50 text-amber-800 border-amber-200',
    bad: 'bg-red-50 text-red-800 border-red-200',
  }[tone] || 'bg-gray-50 text-gray-800 border-gray-200';
  return (
    <div className={`flex-1 border rounded p-3 ${toneCls}`}>
      <div className="text-xl font-semibold">{value.toLocaleString()}</div>
      <div className="text-[11px] uppercase tracking-wide">{label}</div>
    </div>
  );
}

function CoverageBadge({ state }) {
  if (state === 'present') return <span className="inline-block px-2 py-0.5 rounded-full text-[10px] bg-green-100 text-green-700">present</span>;
  if (state === 'schema')  return <span className="inline-block px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-700">schema-defined</span>;
  return <span className="inline-block px-2 py-0.5 rounded-full text-[10px] bg-red-100 text-red-700">gap</span>;
}

export default function DictionaryTab({ dictionary, rawTableData }) {
  const rows = dictionary?.rows || [];
  const dictionaryStatus = dictionary?.status || 'idle';

  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [coverageFilter, setCoverageFilter] = useState('');

  // Pre-compute coverage classification once per (rows, rawTableData) change.
  const coverage = useMemo(
    () => classifyCoverage(rows, tableDefs, rawTableData),
    [rows, rawTableData]
  );

  const summary = useMemo(() => dictionarySummary(rows, coverage), [rows, coverage]);
  const sources = useMemo(() => uniqueValues(rows, 'source'), [rows]);
  const tables = useMemo(() => uniqueValues(rows, 'targetTable'), [rows]);

  const filteredIndices = useMemo(
    () => applyFilters(rows, coverage, { search, source: sourceFilter, table: tableFilter, coverage: coverageFilter }),
    [rows, coverage, search, sourceFilter, tableFilter, coverageFilter]
  );

  if (dictionaryStatus === 'loading') {
    return (
      <div className="max-w-5xl mx-auto p-8 text-sm text-gray-500">
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Data dictionary</h2>
        <p>Loading sysbio dictionary…</p>
      </div>
    );
  }
  if (dictionaryStatus === 'error') {
    return (
      <div className="max-w-5xl mx-auto p-8 text-sm text-red-600">
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Data dictionary</h2>
        <p>Failed to load the dictionary: {dictionary.error}</p>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="max-w-5xl mx-auto p-8 text-sm text-gray-500">
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Data dictionary</h2>
        <p>
          No dictionary loaded. Drop a TSV at <code>public/data/sysbio_dictionary.tsv</code>
          and reference it from <code>public/data/manifest.json</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto p-6">
      <header className="mb-4">
        <h2 className="text-xl font-semibold text-gray-800">Data dictionary</h2>
        <p className="text-sm text-gray-500 mt-1">
          Each row links an AMP source variable to an OMOP concept and target table.
          The four cards below classify rows by whether their target table currently
          has data, is defined-but-empty in the schemas, or is missing from the schemas
          entirely (a gap).
        </p>
      </header>

      <div className="grid grid-cols-4 gap-3 mb-5">
        <SummaryCard label="Dictionary rows" value={summary.total} tone="neutral" />
        <SummaryCard label="Target table has data" value={summary.present} tone="ok" />
        <SummaryCard label="Schema-defined, no data" value={summary.schema} tone="warn" />
        <SummaryCard label="Schema gap" value={summary.gap} tone="bad" />
      </div>

      <div className="flex flex-wrap gap-2 mb-3 items-center">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search variable, description, concept, table…"
          className="flex-1 min-w-[260px] px-3 py-1.5 text-sm border border-gray-300 rounded"
        />
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="px-2 py-1.5 text-sm border border-gray-300 rounded"
        >
          <option value="">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
          className="px-2 py-1.5 text-sm border border-gray-300 rounded"
        >
          <option value="">All target tables</option>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select
          value={coverageFilter}
          onChange={(e) => setCoverageFilter(e.target.value)}
          className="px-2 py-1.5 text-sm border border-gray-300 rounded"
        >
          <option value="">All coverage states</option>
          <option value="present">Present in loaded data</option>
          <option value="schema">Schema-defined but empty</option>
          <option value="gap">Schema gap</option>
        </select>
        <span className="text-xs text-gray-500 ml-auto">
          {filteredIndices.length} of {rows.length} rows
        </span>
      </div>

      <div className="border border-gray-200 rounded overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 sticky top-0">
            <tr className="text-gray-500 uppercase text-[10px] tracking-wide">
              <th className="text-left px-3 py-2">Source</th>
              <th className="text-left px-3 py-2">Variable</th>
              <th className="text-left px-3 py-2 w-[34%]">Description</th>
              <th className="text-left px-3 py-2">Target table</th>
              <th className="text-left px-3 py-2">OMOP concept(s)</th>
              <th className="text-left px-3 py-2">Coverage</th>
            </tr>
          </thead>
          <tbody>
            {filteredIndices.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center text-gray-400 py-6 text-sm">
                  No dictionary rows match the current filters.
                </td>
              </tr>
            )}
            {filteredIndices.map((idx) => {
              const r = rows[idx];
              return (
                <tr key={idx} className="border-t border-gray-100 align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-gray-600">{r.source}</td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap text-gray-800">{r.variable}</td>
                  <td className="px-3 py-2 text-gray-700 leading-snug">{r.description}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.targetTable ? (
                      <code className="text-blue-700">{r.targetTable}</code>
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.conceptIds.length === 0 ? (
                      <span className="text-gray-300">—</span>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {r.conceptIds.map((id, i) => (
                          <div key={id + i} className="font-mono">
                            <a
                              href={`https://athena.ohdsi.org/search-terms/terms/${id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:underline"
                            >
                              {id}
                            </a>
                            {r.conceptNames[i] && (
                              <span className="text-gray-600 ml-1">{r.conceptNames[i]}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2"><CoverageBadge state={coverage[idx]} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
