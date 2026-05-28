import { useCallback, useRef, useState } from 'react';

/**
 * DataUpload — header affordance for loading a *different* dataset than the
 * bundled default. The bundled default at `public/data/` is auto-loaded on
 * startup; this component lets a user point the tool at custom data.
 *
 * Two file-shaped inputs are supported, each with a dedicated button so the
 * file picker can be configured correctly (single file vs. folder):
 *
 *   1. Single file — one JSON or TSV containing rows for any/all tables.
 *   2. Patient folder — a folder of per-patient JSON files; each follows the
 *      same `{ rows: [...] }` shape used by the bundled patient JSONs.
 *
 * Both produce the same normalized tableData payload:
 *   { [TABLE_NAME]: [{ values: { col: val, ... } }, ...] }
 *
 * The parent's `onDataLoaded(tableData)` is called once per successful load.
 * The parent decides whether to replace or append (see App.jsx).
 */

// ---------- format parsers ----------

/**
 * Long-format TSV:
 *   table\tcolumn\trow_index\tvalue
 *   PERSON\tperson_id\t0\tP001
 *   PERSON\tgender_concept_id\t0\t8507
 *   ...
 */
function parseTSV(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) {
    throw new Error('TSV must have a header row and at least one data row.');
  }
  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  const ti = header.indexOf('table');
  const ci = header.indexOf('column');
  const ri = header.indexOf('row_index');
  const vi = header.indexOf('value');
  if (ti < 0 || ci < 0 || ri < 0 || vi < 0) {
    throw new Error('TSV header must contain: table, column, row_index, value');
  }
  const grouped = {};
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split('\t');
    if (parts.length < 4) continue;
    const table = parts[ti].trim();
    const column = parts[ci].trim();
    const rowIndex = parts[ri].trim();
    const value = parts[vi] !== undefined ? parts[vi].trim() : '';
    if (!table || !column) continue;
    const key = `${table}::${rowIndex}`;
    if (!grouped[key]) grouped[key] = { table, values: {} };
    grouped[key].values[column] = value;
  }
  const tableData = {};
  for (const entry of Object.values(grouped)) {
    if (!tableData[entry.table]) tableData[entry.table] = [];
    tableData[entry.table].push({ values: entry.values });
  }
  return tableData;
}

/**
 * JSON in `{ rows: [{ table, values }, ...] }` shape.
 * Same shape produced by each per-patient JSON in the bundled default.
 */
function parseJSON(text) {
  const data = JSON.parse(text);
  if (!data.rows || !Array.isArray(data.rows)) {
    throw new Error('JSON must contain a "rows" array at the top level.');
  }
  const tableData = {};
  for (const row of data.rows) {
    if (!row || !row.table || !row.values || typeof row.values !== 'object') continue;
    const t = String(row.table).trim();
    if (!tableData[t]) tableData[t] = [];
    tableData[t].push({ values: row.values });
  }
  return tableData;
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(e.target.result);
    r.onerror = () => reject(r.error || new Error(`read failed: ${file.name}`));
    r.readAsText(file);
  });
}

function mergeInto(agg, partial) {
  for (const [t, rows] of Object.entries(partial)) {
    if (!agg[t]) agg[t] = [];
    for (const r of rows) agg[t].push(r);
  }
}

async function loadFolderOfJsons(fileList) {
  const tableData = {};
  const skipped = [];
  const errors = [];
  let fileCount = 0;
  for (const file of fileList) {
    if (!file.name.toLowerCase().endsWith('.json')) {
      skipped.push(file.name);
      continue;
    }
    try {
      const text = await readFileAsText(file);
      mergeInto(tableData, parseJSON(text));
      fileCount += 1;
    } catch (err) {
      errors.push(`${file.name}: ${err.message}`);
    }
  }
  return { tableData, fileCount, skipped, errors };
}

// ---------- help panel ----------

function FormatHelp() {
  return (
    <div className="absolute right-0 top-full mt-2 w-[480px] max-w-[90vw] bg-white text-gray-800 border border-gray-200 rounded-md shadow-lg p-4 text-xs leading-relaxed z-50">
      <div className="font-semibold text-sm mb-2">Custom dataset formats</div>
      <p className="mb-3 text-gray-600">
        The bundled <code className="px-1 bg-gray-100 rounded">public/data/</code> dataset
        loads automatically on startup. Use these buttons to point the tool at
        different data. The new data <strong>replaces</strong> what's currently
        loaded; reload the page to restore the bundled default.
      </p>
      <div className="mb-3">
        <div className="font-semibold mb-1">Single file (.json or .tsv)</div>
        <div className="text-gray-600 mb-1">One file containing rows for any/all tables.</div>
        <div className="font-mono bg-gray-50 border border-gray-200 rounded p-2 mb-1">
          {'{ "rows": [ { "table": "PERSON", "values": { "person_id": "P001", "year_of_birth": 1965 } }, ... ] }'}
        </div>
        <div className="text-gray-500">Or TSV with columns: <code>table</code>, <code>column</code>, <code>row_index</code>, <code>value</code>.</div>
      </div>
      <div className="mb-2">
        <div className="font-semibold mb-1">Patient folder</div>
        <div className="text-gray-600 mb-1">
          A folder of per-patient JSON files (one per patient). Each file uses
          the same shape as the single-file JSON above. The bundled folder at
          <code className="px-1 bg-gray-100 rounded">public/data/patients/</code>
          is the reference example.
        </div>
      </div>
      <div className="text-gray-500 pt-2 border-t border-gray-100">
        Table names must match OMOP table names in the active set
        (<code>case_clinical_file</code>): PERSON, OBSERVATION, FILE_ASSET,
        SPECIMEN, OBSERVATION, ASSAY, MEASUREMENT, CDM_SOURCE, FILE_ASSET,
        FACT_RELATIONSHIP, etc.
      </div>
    </div>
  );
}

// ---------- main component ----------

export default function DataUpload({ onDataLoaded }) {
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const handleFileClick = useCallback(() => fileInputRef.current?.click(), []);
  const handleFolderClick = useCallback(() => folderInputRef.current?.click(), []);

  const handleFileChange = useCallback(
    async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      const ok = window.confirm(
        `Replace currently-loaded data with "${file.name}"?\n\n` +
        `(Reload the page to restore the bundled default.)`
      );
      if (!ok) return;

      try {
        const text = await readFileAsText(file);
        const tableData = file.name.toLowerCase().endsWith('.tsv')
          ? parseTSV(text)
          : parseJSON(text);
        const rowCount = Object.values(tableData).reduce((s, r) => s + r.length, 0);
        if (rowCount === 0) {
          window.alert('No data rows found in the file.');
          return;
        }
        onDataLoaded(tableData, { source: file.name });
      } catch (err) {
        window.alert(`Failed to parse "${file.name}":\n${err.message}`);
      }
    },
    [onDataLoaded]
  );

  const handleFolderChange = useCallback(
    async (e) => {
      const list = e.target.files;
      e.target.value = '';
      if (!list || list.length === 0) return;

      const folderName = list[0]?.webkitRelativePath?.split('/')[0] || 'selected folder';
      const ok = window.confirm(
        `Replace currently-loaded data with the contents of "${folderName}"?\n\n` +
        `(Reload the page to restore the bundled default.)`
      );
      if (!ok) return;

      try {
        const { tableData, fileCount, skipped, errors } = await loadFolderOfJsons(list);
        const rowCount = Object.values(tableData).reduce((s, r) => s + r.length, 0);
        if (rowCount === 0) {
          window.alert('No JSON patient files found in the folder.');
          return;
        }
        onDataLoaded(tableData, { source: folderName, fileCount, skipped, errors });
      } catch (err) {
        window.alert(`Folder load failed:\n${err.message}`);
      }
    },
    [onDataLoaded]
  );

  return (
    <div className="relative flex items-center gap-1">
      <span className="text-xs text-gray-400 mr-1">Custom data:</span>
      <button
        type="button"
        className="text-gray-300 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400"
        onClick={handleFileClick}
        title="Replace current data with one .json or .tsv file containing { rows: [...] } (JSON) or table/column/row_index/value (TSV)."
      >
        Single file…
      </button>
      <button
        type="button"
        className="text-gray-300 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400"
        onClick={handleFolderClick}
        title="Replace current data with a folder of per-patient JSON files (each with a top-level rows: [...] array)."
      >
        Patient folder…
      </button>
      <button
        type="button"
        className="text-gray-400 hover:text-white text-xs border border-gray-600 rounded px-1.5 py-1 hover:border-gray-400 ml-0.5"
        onClick={() => setHelpOpen((v) => !v)}
        aria-label="Show file-format help"
        title="What file types and shapes are accepted?"
      >
        Format?
      </button>
      {helpOpen && <FormatHelp />}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.tsv"
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        directory=""
        multiple
        onChange={handleFolderChange}
        className="sr-only"
        tabIndex={-1}
      />
    </div>
  );
}
