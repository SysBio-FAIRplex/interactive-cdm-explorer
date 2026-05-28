import { summarizeRawTableData } from '../../utils/rawTableData';

/**
 * Placeholder content for tabs whose real implementations are still being ported.
 *
 * Each placeholder receives the same props (currently just `rawTableData`) so
 * that as we replace them one at a time with real implementations, the
 * surrounding App.jsx wiring stays unchanged.
 *
 * Showing the loaded-data summary serves a dual purpose:
 *   1) Confirms the app-level `rawTableData` plumbing is alive.
 *   2) Gives the user something useful to look at while real tabs are built.
 */

function ScaffoldShell({ title, lede, rawTableData, children }) {
  const summary = summarizeRawTableData(rawTableData);
  return (
    <div className="max-w-5xl mx-auto p-8">
      <h2 className="text-xl font-semibold text-gray-800 mb-1">{title}</h2>
      {lede && <p className="text-sm text-gray-500 mb-6">{lede}</p>}
      <div className="bg-white border border-gray-200 rounded-md p-5 mb-6">
        <div className="text-xs uppercase tracking-wide text-gray-400 mb-2">Loaded data</div>
        <div className="flex items-baseline gap-6">
          <div>
            <div className="text-2xl font-semibold text-gray-900">{summary.rowCount.toLocaleString()}</div>
            <div className="text-xs text-gray-500">rows</div>
          </div>
          <div>
            <div className="text-2xl font-semibold text-gray-900">{summary.tableCount}</div>
            <div className="text-xs text-gray-500">tables</div>
          </div>
        </div>
        {summary.tableCount === 0 && (
          <p className="text-xs text-gray-400 mt-3">
            The bundled dataset loads automatically on startup. Watch the header
            for load status. If it never finishes, the data files at
            <code className="px-1">public/data/patients/</code> may be missing or
            malformed — check the dev console.
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

export function CoveragePlaceholder({ rawTableData }) {
  return (
    <ScaffoldShell
      title="Coverage"
      lede="Patient × table heatmap and per-table field-level coverage. Implementation pending."
      rawTableData={rawTableData}
    >
      <p className="text-sm text-gray-500">
        This tab will port the dashboard's coverage matrix and field-level table.
      </p>
    </ScaffoldShell>
  );
}

export function LinkagePlaceholder({ rawTableData }) {
  return (
    <ScaffoldShell
      title="Multi-modal linkage"
      lede="VISIT → PROCEDURE → SPECIMEN → ASSAY → FILE_ASSET chain per patient. Implementation pending."
      rawTableData={rawTableData}
    >
      <p className="text-sm text-gray-500">
        Will support both compact (all patients) and detailed (one patient) modes plus
        a global linkage-stats panel.
      </p>
    </ScaffoldShell>
  );
}

export function QueryPlaceholder({ rawTableData }) {
  return (
    <ScaffoldShell
      title="Query simulator"
      lede="Cohort selection illustrated as logic gates. Implementation pending."
      rawTableData={rawTableData}
    >
      <p className="text-sm text-gray-500">
        Two views planned: <strong>Population</strong> (Sankey-flavored gate flow) and{' '}
        <strong>Individual</strong> (per-patient pass/fail trace). Gates evaluate in the
        order you enter them; a notice will explain that this isn't necessarily optimal.
      </p>
    </ScaffoldShell>
  );
}

export function DictionaryPlaceholder({ rawTableData }) {
  return (
    <ScaffoldShell
      title="Data dictionary"
      lede="Variable-to-OMOP-table mapping from sysbio_dd_05-04-2026.tsv. Implementation pending."
      rawTableData={rawTableData}
    >
      <p className="text-sm text-gray-500">
        Will load the 668-row dictionary TSV and surface filters (source study,
        target table, coverage state) plus search.
      </p>
    </ScaffoldShell>
  );
}

export function AboutPlaceholder({ rawTableData }) {
  return (
    <ScaffoldShell
      title="About"
      lede="How this tool works."
      rawTableData={rawTableData}
    >
      <p className="text-sm text-gray-600 mb-2">
        Interactive ERD plus dashboard views for the OMOP-extended omics CDM. Loads
        synthetic patient JSONs (or a single JSON/TSV file) client-side; no backend.
      </p>
      <p className="text-sm text-gray-500">
        Full About content will be ported from the standalone dashboard.
      </p>
    </ScaffoldShell>
  );
}
