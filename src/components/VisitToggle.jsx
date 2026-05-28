import { useState, useRef, useEffect, useMemo } from 'react';

/**
 * VisitToggle — header dropdown listing every visit_occurrence_id present in
 * the loaded data (for currently-visible patients) together with the count
 * of records linked to it across other tables.
 *
 * Selecting a visit dims rows in other tables that have a
 * `visit_occurrence_id` column but whose value doesn't match the selected
 * visit. Rows in tables that don't have a `visit_occurrence_id` column
 * (PERSON, FILE_ASSET, CDM_SOURCE, etc.) stay visible.
 *
 * Note: this v1 filter is direct-FK only. Records that link to a visit
 * transitively (e.g., an ASSAY linked via SPECIMEN linked via OBSERVATION)
 * aren't currently dimmed — they have no visit_occurrence_id column to
 * compare against.
 *
 * @param {Array<{ id: string, label?: string, personId?: string|null, conceptId?: any, date?: any, countsByTable: Object<string,number>, total: number }>} visits
 * @param {string|null} selectedVisitId
 * @param {(id: string|null) => void} onSelect
 */
export default function VisitToggle({ visits, selectedVisitId, onSelect }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const sortedVisits = useMemo(() => {
    return [...visits].sort((a, b) => {
      // Sort by personId first, then by visit id (natural sort)
      const ap = String(a.personId || '');
      const bp = String(b.personId || '');
      const pidCmp = ap.localeCompare(bp, undefined, { numeric: true, sensitivity: 'base' });
      if (pidCmp !== 0) return pidCmp;
      return String(a.id).localeCompare(String(b.id), undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [visits]);

  if (visits.length === 0) return null;

  const selected = visits.find((v) => v.id === selectedVisitId);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className={`bg-gray-700 text-white text-sm rounded px-3 py-1.5 border focus:outline-none ${
          selectedVisitId
            ? 'border-blue-400 hover:bg-gray-600'
            : 'border-gray-600 hover:bg-gray-600'
        }`}
        onClick={() => setOpen(!open)}
        title={
          selectedVisitId
            ? `Filtering to visit ${selectedVisitId}. Click to choose another or clear.`
            : 'Filter ERD rows to one visit_occurrence_id'
        }
      >
        {selectedVisitId
          ? `Visit ${selected ? selected.label || selected.id : selectedVisitId}`
          : `Visit (all ${visits.length})`}
      </button>

      {open && (
        <div
          className="absolute top-full left-0 mt-1 bg-white rounded-lg shadow-lg border border-gray-200 z-50 max-h-[480px] overflow-hidden flex flex-col"
          style={{ minWidth: 360 }}
        >
          <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center justify-between text-xs text-gray-500">
            <span>{visits.length} visit{visits.length === 1 ? '' : 's'} across visible patients</span>
            {selectedVisitId && (
              <button
                type="button"
                onClick={() => { onSelect(null); setOpen(false); }}
                className="text-blue-600 hover:underline"
              >
                Clear filter
              </button>
            )}
          </div>
          <div className="overflow-y-auto flex-1">
            <button
              type="button"
              onClick={() => { onSelect(null); setOpen(false); }}
              className={`block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 border-b border-gray-100 ${
                !selectedVisitId ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-700'
              }`}
            >
              All visits (no filter)
            </button>
            {sortedVisits.map((v) => {
              const isActive = v.id === selectedVisitId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => { onSelect(v.id); setOpen(false); }}
                  className={`block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 border-b border-gray-50 ${
                    isActive ? 'bg-blue-50' : ''
                  }`}
                >
                  <div className="flex items-baseline gap-2">
                    <span className={`font-mono ${isActive ? 'text-blue-700 font-semibold' : 'text-gray-800'}`}>
                      visit {v.id}
                    </span>
                    {v.personId && (
                      <span className="text-[10px] text-gray-400">person {v.personId}</span>
                    )}
                    <span className="ml-auto text-[10px] text-gray-500">{v.total} records</span>
                  </div>
                  {Object.keys(v.countsByTable).length > 0 && (
                    <div className="mt-1 text-[10px] text-gray-500 flex flex-wrap gap-x-2 gap-y-0.5">
                      {Object.entries(v.countsByTable)
                        .sort(([, a], [, b]) => b - a)
                        .map(([t, c]) => (
                          <span key={t}>
                            <span className="text-gray-400">{t}</span>{' '}
                            <span className="font-semibold text-gray-700">{c}</span>
                          </span>
                        ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
