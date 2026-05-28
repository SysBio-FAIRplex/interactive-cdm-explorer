import { memo } from 'react';

/**
 * Tabs — renders the top-level tab navigation bar.
 *
 * Stateless and controlled: the parent owns `activeTab`. The parent is also
 * responsible for rendering the tab content panes (we don't render children
 * here) — typically by toggling CSS visibility so heavyweight panes like the
 * ERD canvas stay mounted across tab switches and keep their state.
 *
 * @param {Array<{ id: string, label: string, count?: number|string }>} tabs
 * @param {string} activeTab
 * @param {(id: string) => void} onChange
 */
function Tabs({ tabs, activeTab, onChange }) {
  return (
    <nav
      role="tablist"
      aria-label="Application sections"
      className="bg-white border-b border-gray-200 px-5 flex gap-0 shrink-0"
    >
      {tabs.map((t) => {
        const isActive = t.id === activeTab;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={isActive}
            type="button"
            onClick={() => onChange(t.id)}
            className={
              'bg-transparent border-0 px-4 py-3 text-sm font-medium border-b-2 transition-colors ' +
              (isActive
                ? 'text-blue-600 border-blue-600'
                : 'text-gray-500 border-transparent hover:text-gray-700')
            }
          >
            {t.label}
            {t.count != null && (
              <span className="ml-1.5 text-xs text-gray-400">({t.count})</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

export default memo(Tabs);
