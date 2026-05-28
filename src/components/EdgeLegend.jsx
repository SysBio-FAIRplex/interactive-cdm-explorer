import { useState } from 'react';
import { Panel } from '@xyflow/react';

export default function EdgeLegend({ globalDimmed, onToggleGlobalDim }) {
  // Default expanded so first-time viewers see polymorphic + FACT_RELATIONSHIP
  // entries without having to discover the toggle.
  const [expanded, setExpanded] = useState(true);

  return (
    <Panel position="top-right">
      <div
        className="bg-white/90 backdrop-blur rounded-lg shadow border border-gray-200"
        style={{ fontSize: '12px', maxWidth: 260 }}
      >
        {/* Collapsed bar — always visible */}
        <div className="flex items-center gap-2 px-2.5 py-1.5">
          <button
            className="text-gray-500 hover:text-gray-700 font-medium cursor-pointer"
            style={{ fontSize: '12px' }}
            onClick={() => setExpanded((p) => !p)}
          >
            Legend {expanded ? '▾' : '▸'}
          </button>
          <button
            className={`text-xs font-medium px-2 py-0.5 rounded border cursor-pointer transition-colors ${
              globalDimmed
                ? 'bg-amber-100 border-amber-400 text-amber-800 hover:bg-amber-200'
                : 'bg-gray-100 border-gray-300 text-gray-600 hover:bg-gray-200'
            }`}
            onClick={onToggleGlobalDim}
            title={globalDimmed
              ? 'Restore all edges. Double-click individual edges to restore selectively.'
              : 'Dim all edges. Double-click individual edges to restore. Table DIM button or row headers for focused dimming.'}
          >
            {globalDimmed ? 'Restore All' : 'Dim All'}
          </button>
        </div>
        {/*
          Expanded legend — shows line patterns only, in neutral gray.
          Edge color is set per-source-table at render time, so the legend
          intentionally avoids assigning a color to any pattern.
        */}
        {expanded && (
          <div className="px-2.5 pb-2 flex flex-col gap-2 border-t border-gray-200 pt-2">
            <div className="flex items-center gap-3">
              <svg width="64" height="10" style={{ overflow: 'visible' }}>
                <line x1="0" y1="5" x2="64" y2="5" stroke="#6b7280" strokeWidth="3" />
              </svg>
              <span className="text-gray-700">Standard FK</span>
            </div>
            <div className="flex items-center gap-3">
              <svg width="64" height="10" style={{ overflow: 'visible' }}>
                <line x1="0" y1="5" x2="64" y2="5" stroke="#6b7280" strokeWidth="3.5" strokeDasharray="8 4" />
              </svg>
              <span className="text-gray-700">Polymorphic FK</span>
            </div>
            <div className="flex items-center gap-3">
              <svg width="64" height="10" style={{ overflow: 'visible' }}>
                <line x1="0" y1="5" x2="64" y2="5" stroke="#6b7280" strokeWidth="2.5" strokeDasharray="4 4" />
              </svg>
              <span className="text-gray-700">FACT_RELATIONSHIP</span>
            </div>
            <div className="pt-1 mt-0.5 border-t border-gray-100 text-[10px] text-gray-400 leading-snug">
              Edge color tracks the source table (set in the Tables toggle); the
              line pattern indicates the FK type: solid for direct FK, long
              dashes for polymorphic FK, short dashes for FACT_RELATIONSHIP pairs.
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
