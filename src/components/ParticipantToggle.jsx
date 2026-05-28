import { useState, useRef, useEffect, useMemo } from 'react';

/**
 * ParticipantToggle — dropdown listing every loaded patient (person_id),
 * with a checkbox to show/hide each one and Show All / Hide All shortcuts.
 *
 * "Hide" maps to the existing personActions state at `personId → 'remove'`,
 * which propagates through useEdgeResolution + TableNode to drop the
 * patient's edges (and dim their rows). "Show" is the absence of any action
 * for that personId (= null in the personActions map).
 *
 * @param {Array<string>} personIds - all person_ids found in the loaded data
 * @param {Object<string, 'highlight'|'dim'|'remove'>} personActions - current actions map
 * @param {(personId: string, action: 'highlight'|'dim'|'remove'|null) => void} onSetAction
 * @param {(action: 'remove'|null) => void} onSetAll - optional bulk setter
 */
export default function ParticipantToggle({ personIds, personLabels = {}, personActions, onSetAction, onSetAll }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const sortedIds = useMemo(() => {
    return [...personIds].sort((a, b) => {
      // Natural sort: numeric within strings ("person_2" before "person_10")
      const aStr = String(a);
      const bStr = String(b);
      return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [personIds]);

  const filtered = useMemo(() => {
    if (!filter) return sortedIds;
    const q = filter.toLowerCase();
    return sortedIds.filter((id) => String(id).toLowerCase().includes(q));
  }, [sortedIds, filter]);

  const hiddenCount = useMemo(
    () => sortedIds.filter((id) => personActions[id] === 'remove').length,
    [sortedIds, personActions]
  );
  const visibleCount = sortedIds.length - hiddenCount;

  if (sortedIds.length === 0) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="bg-gray-700 text-white text-sm rounded px-3 py-1.5 border border-gray-600 hover:bg-gray-600 focus:outline-none focus:border-blue-400"
        onClick={() => setOpen(!open)}
        title="Show or hide individual patients across the canvas"
      >
        Patients ({visibleCount}/{sortedIds.length})
      </button>

      {open && (
        <div
          className="absolute top-full left-0 mt-1 bg-white rounded-lg shadow-lg border border-gray-200 z-50 max-h-[480px] overflow-hidden flex flex-col"
          style={{ minWidth: 280 }}
        >
          <div className="p-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search…"
              className="flex-1 px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:border-blue-400"
            />
            <button
              type="button"
              onClick={() => onSetAll?.(null)}
              className="text-xs text-blue-600 hover:underline"
              title="Show all patients"
            >
              Show all
            </button>
            <button
              type="button"
              onClick={() => onSetAll?.('remove')}
              className="text-xs text-red-600 hover:underline"
              title="Hide all patients"
            >
              Hide all
            </button>
          </div>

          <div className="overflow-y-auto flex-1">
            {filtered.length === 0 && (
              <div className="px-3 py-4 text-xs text-gray-400 text-center">
                No patients match "{filter}".
              </div>
            )}
            {filtered.map((pid) => {
              const action = personActions[pid];
              const isHidden = action === 'remove';
              return (
                <label
                  key={pid}
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-sm cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={!isHidden}
                    onChange={() => onSetAction(pid, isHidden ? null : 'remove')}
                    className="rounded cursor-pointer"
                  />
                  <span
                    className={`font-mono text-xs flex-1 ${isHidden ? 'text-gray-400 line-through' : 'text-gray-800'}`}
                    title={personLabels[pid] && personLabels[pid] !== pid ? `person_id: ${pid}` : undefined}
                  >
                    {personLabels[pid] || pid}
                  </span>
                  {action === 'highlight' && (
                    <span className="text-[10px] text-blue-600 uppercase tracking-wide">focus</span>
                  )}
                  {action === 'dim' && (
                    <span className="text-[10px] text-amber-600 uppercase tracking-wide">dim</span>
                  )}
                </label>
              );
            })}
          </div>

          <div className="px-3 py-2 border-t border-gray-100 bg-gray-50 text-[11px] text-gray-500">
            {visibleCount} shown · {hiddenCount} hidden. Click a row to toggle.
          </div>
        </div>
      )}
    </div>
  );
}
