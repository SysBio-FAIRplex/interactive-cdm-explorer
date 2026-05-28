import { useEffect, useRef, useState } from 'react';
import { mergeRawTableData } from '../utils/rawTableData';

/**
 * useDefaultDataLoader — auto-loads the bundled default dataset on first mount.
 *
 * Vite serves files in `public/` at the site root. On startup this hook
 * fetches `/data/manifest.json` and then each patient JSON listed there,
 * accumulates the rows into a single `tableData` payload, and calls
 * `onData(tableData, labels)` once when everything is loaded. `labels` is a
 * `person_id → display label` map derived from each file's name (e.g.,
 * `person_01_AD1.json` → label "person_01_AD1").
 *
 * Failures are degraded gracefully: a missing manifest puts the hook into
 * 'idle' (no data loaded; user falls back to manual Upload File / Load
 * Folder). Individual patient files that fail to load are skipped with a
 * console warning but do not abort the whole load.
 *
 * @param {(tableData: Object, labels: Object<string, string>) => void} onData
 * @returns {{ status: 'idle'|'loading'|'ready'|'error', progress: {loaded:number,total:number}, error: string|null, datasetName: string|null }}
 */
export function useDefaultDataLoader(onData) {
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState(null);
  const [datasetName, setDatasetName] = useState(null);

  // Keep a ref to the latest callback so the once-only effect always invokes
  // the freshest closure without us having to declare onData as a dep
  // (which would re-trigger the fetch on every parent render).
  const onDataRef = useRef(onData);
  useEffect(() => {
    onDataRef.current = onData;
  }, [onData]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        // Manifest is optional. If absent, we stay idle and the user uses
        // the manual loaders.
        const manifestRes = await fetch('/data/manifest.json');
        if (!manifestRes.ok) {
          if (manifestRes.status === 404) {
            return; // no default dataset shipped — fine
          }
          throw new Error(`manifest fetch returned ${manifestRes.status}`);
        }
        const manifest = await manifestRes.json();
        const files = manifest?.patients?.files;
        const folder = manifest?.patients?.path || 'patients';

        if (!Array.isArray(files) || files.length === 0) {
          return; // manifest exists but no patients listed
        }

        setStatus('loading');
        setDatasetName(manifest?.name || 'Bundled synth-pts');
        setProgress({ loaded: 0, total: files.length });

        let accumulator = {};
        const labels = {}; // person_id → display label
        for (let i = 0; i < files.length; i++) {
          if (cancelled) return;
          const filename = files[i];
          const url = `/data/${folder}/${encodeURIComponent(filename)}`;
          const baseLabel = filename.replace(/\.json$/i, '');
          try {
            const res = await fetch(url);
            if (!res.ok) {
              console.warn(`[useDefaultDataLoader] ${filename}: HTTP ${res.status}`);
              continue;
            }
            const payload = await res.json();
            if (Array.isArray(payload?.rows)) {
              const fileTableData = {};
              const personIdsInFile = new Set();
              for (const row of payload.rows) {
                if (!row?.table || !row?.values || typeof row.values !== 'object') continue;
                const t = String(row.table).trim();
                if (!fileTableData[t]) fileTableData[t] = [];
                fileTableData[t].push({ values: row.values });
                const pid = row.values.person_id;
                if (pid != null && String(pid).trim() !== '') {
                  personIdsInFile.add(String(pid).trim());
                }
              }
              // Use the filename (sans .json) as the label for every
              // person_id this file contributed rows for.
              for (const pid of personIdsInFile) {
                if (!labels[pid]) labels[pid] = baseLabel;
              }
              accumulator = mergeRawTableData(accumulator, fileTableData);
            }
          } catch (e) {
            console.warn(`[useDefaultDataLoader] failed to parse ${filename}:`, e);
          } finally {
            if (!cancelled) setProgress({ loaded: i + 1, total: files.length });
          }
        }

        if (cancelled) return;
        onDataRef.current(accumulator, labels);
        setStatus('ready');
      } catch (e) {
        if (cancelled) return;
        setError(e.message || String(e));
        setStatus('error');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { status, progress, error, datasetName };
}
