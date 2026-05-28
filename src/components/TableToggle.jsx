import { useState, useRef, useEffect } from 'react';
import { useTableColors } from '../utils/tableColors';

export default function TableToggle({ allTables, visibleTableNames, hiddenTableEdgeImpact, onToggle, onLocate }) {
  const { getColor } = useTableColors();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  if (!allTables || allTables.length === 0) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        className="bg-gray-700 text-white text-sm rounded px-3 py-1.5 border border-gray-600 hover:bg-gray-600 focus:outline-none focus:border-blue-400"
        onClick={() => setOpen(!open)}
      >
        Tables ({visibleTableNames.length}/{allTables.length})
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1 bg-white rounded-lg shadow-lg border border-gray-200 z-50 py-1 max-h-96 overflow-y-auto" style={{ minWidth: 280 }}>
          {allTables.map((t) => {
            const isVisible = visibleTableNames.includes(t.tableName);
            const color = getColor(t.tableName);
            const impact = !isVisible ? hiddenTableEdgeImpact?.[t.tableName] : null;
            let impactDetailLines = '';
            if (impact) {
              impactDetailLines = Object.entries(impact.detail || {})
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n');
            }
            return (
              <div
                key={t.tableName}
                className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-sm"
              >
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={() => onToggle(t.tableName, !isVisible)}
                  className="rounded cursor-pointer"
                />
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span
                  className={`font-mono text-xs flex-1 ${isVisible ? 'text-gray-800 hover:text-blue-600 cursor-pointer' : 'text-gray-400'}`}
                  onClick={isVisible ? () => onLocate?.(t.tableName) : undefined}
                  title={isVisible ? `Zoom to ${t.tableName}` : undefined}
                >
                  {t.tableName}
                </span>
                {impact && (
                  <span
                    className="ml-1 text-[10px] font-mono text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 cursor-help shrink-0"
                    title={`Enabling this table would add ${impact.total} edge${impact.total === 1 ? '' : 's'} between currently-visible tables:\n${impactDetailLines}`}
                  >
                    +{impact.total}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
