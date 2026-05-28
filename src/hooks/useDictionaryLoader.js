import { useEffect, useState } from 'react';
import { parseTSV } from '../utils/tsvParser';
import { normalizeRow } from '../utils/dictionary';

/**
 * useDictionaryLoader — auto-fetch the bundled sysbio dictionary TSV from
 * `/data/manifest.json` → `dictionary.path` on first mount.
 *
 * Failures are silent (the Dictionary tab degrades gracefully). Returns the
 * normalized rows and status. Headers are exposed too in case a future view
 * wants to surface every original TSV column.
 *
 * @returns {{
 *   status: 'idle'|'loading'|'ready'|'error',
 *   headers: string[],
 *   rows: Array,
 *   error: string|null,
 * }}
 */
export function useDictionaryLoader() {
  const [status, setStatus] = useState('idle');
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const manifestRes = await fetch('/data/manifest.json');
        if (!manifestRes.ok) {
          if (manifestRes.status === 404) return;
          throw new Error(`manifest fetch returned ${manifestRes.status}`);
        }
        const manifest = await manifestRes.json();
        const path = manifest?.dictionary?.path;
        if (!path) return;

        setStatus('loading');
        const res = await fetch(`/data/${path}`);
        if (!res.ok) throw new Error(`dictionary fetch returned ${res.status}`);
        const text = await res.text();
        if (cancelled) return;

        const { headers: h, rows: rawRows } = parseTSV(text);
        if (cancelled) return;

        const normalized = rawRows.map(normalizeRow);
        setHeaders(h);
        setRows(normalized);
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
  }, []);

  return { status, headers, rows, error };
}
