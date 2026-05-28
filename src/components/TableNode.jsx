import { memo, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Handle, Position, useReactFlow, useUpdateNodeInternals } from '@xyflow/react';
import { useTableColors, POLYMORPHIC_COLOR } from '../utils/tableColors';
import { getAllFieldConceptEntries, getAllDomainConceptEntries } from '../utils/polymorphicResolver';
import { getConceptInfo } from '../utils/conceptResolver';

// Layout constants
const COL_ROW_HEIGHT = 24;   // height of each column-as-row
const HEADER_HEIGHT = 44;    // colored header bar
const CHAR_WIDTH = 7.2;      // approx width of one char at 12px monospace
// Label column is a CONSTANT across all tables — guarantees visual
// consistency on the canvas. Column names longer than this width truncate
// with ellipsis; hovering the label shows the full name in a title tooltip.
const LABEL_COL_WIDTH = 180;
// Data columns auto-size per row, bounded by these limits. Long values wrap
// (concept-name cells) or truncate to fit (inputs).
const DATA_COL_MIN = 140;
const DATA_COL_MAX = 280;
const FOOTER_HEIGHT = 32;    // add row bar

// Inject self-ref pulse animation once
let selfRefStyleInjected = false;
function ensureSelfRefPulseStyle() {
  if (selfRefStyleInjected) return;
  selfRefStyleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    @keyframes self-ref-pulse {
      0%, 100% { border-left-color: var(--sr-color); }
      50% { border-left-color: var(--sr-color-dim); }
    }
  `;
  document.head.appendChild(style);
}

function hasAnyFK(schema) {
  return schema.columns.some((c) => c.fk || c.polymorphicFK || c.domainFK);
}

function isKeyColumn(col) {
  return col.isPK || col.fk || col.polymorphicFK || col.domainFK;
}

function isConceptIdColumn(col) {
  if (col.fk || col.polymorphicFK || col.domainFK) return false;
  return col.name.endsWith('_concept_id');
}

function getCondensedColumns(columns, maxCols = 8) {
  const priority = [];
  const rest = [];
  for (const col of columns) {
    if (isKeyColumn(col)) {
      priority.push(col);
    } else if (!col.name.toLowerCase().includes('source')) {
      rest.push(col);
    }
  }
  return [...priority, ...rest].slice(0, maxCols);
}

function ColumnBadge({ col, getColor }) {
  if (col.isPK) return null;
  if (col.fk) {
    const targetColor = getColor(col.fk.table);
    return (
      <span
        className="ml-1 font-bold px-0.5 rounded"
        style={{ color: '#fff', backgroundColor: targetColor, fontSize: '9px' }}
      >
        FK
      </span>
    );
  }
  if (col.polymorphicFK) {
    return (
      <span
        className="ml-1 font-bold px-0.5 rounded"
        style={{ color: '#fff', backgroundColor: POLYMORPHIC_COLOR, fontSize: '9px' }}
      >
        POLY
      </span>
    );
  }
  if (col.domainFK) {
    return (
      <span
        className="ml-1 font-bold px-0.5 rounded"
        style={{ color: '#fff', backgroundColor: POLYMORPHIC_COLOR, fontSize: '9px' }}
      >
        DOM
      </span>
    );
  }
  return null;
}

// Dropdown cell for polymorphic resolver columns
const ResolverSelect = memo(function ResolverSelect({ value, onChange, rowIdx, colName, entries }) {
  const [local, setLocal] = useState(value || '');
  const prevValue = useRef(value);

  useEffect(() => {
    if (value !== prevValue.current) {
      setLocal(value || '');
      prevValue.current = value;
    }
  }, [value]);

  const handleChange = useCallback((e) => {
    const newVal = e.target.value;
    setLocal(newVal);
    onChange(rowIdx, colName, newVal);
  }, [rowIdx, colName, onChange]);

  return (
    <select
      className="nodrag nowheel w-full bg-transparent border-0 outline-none font-mono px-0.5 text-gray-800 focus:bg-blue-50 cursor-pointer"
      style={{ fontSize: '12px', height: COL_ROW_HEIGHT }}
      value={local}
      onChange={handleChange}
    >
      <option value="">--</option>
      {entries.map((entry) => (
        <option key={entry.id} value={entry.id}>
          {entry.id} — {entry.label}
        </option>
      ))}
    </select>
  );
});

// Concept ID tooltip
function ConceptTooltip({ info, conceptId }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback((e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(String(conceptId)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  }, [conceptId]);

  return (
    <div
      className="absolute z-50 pointer-events-auto"
      style={{
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-50%)',
        marginBottom: 4,
      }}
    >
      <div
        className="bg-gray-900 text-white rounded px-2 py-1 shadow-lg whitespace-nowrap"
        style={{ fontSize: '11px' }}
      >
        <div className="flex items-center gap-1.5">
          <span className="font-bold">ID: {conceptId}</span>
          <button
            className="nodrag hover:text-blue-300 cursor-pointer"
            style={{ fontSize: '11px', lineHeight: 1 }}
            onClick={handleCopy}
            title="Copy concept ID"
          >
            {copied ? '✓' : '⧉'}
          </button>
          {copied && <span className="text-green-300 text-xs">Copied!</span>}
        </div>
        <div className="text-gray-300" style={{ fontSize: '10px' }}>
          {info.vocabulary} | {info.domain}
        </div>
      </div>
    </div>
  );
}

// Editable cell
const Cell = memo(function Cell({ value, onChange, rowIdx, colName, isConceptId }) {
  const [local, setLocal] = useState(value || '');
  const [editing, setEditing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(false);
  const prevValue = useRef(value);
  const inputRef = useRef(null);

  useEffect(() => {
    if (value !== prevValue.current) {
      setLocal(value || '');
      prevValue.current = value;
    }
  }, [value]);

  const conceptInfo = useMemo(() => {
    if (!isConceptId || !local) return null;
    return getConceptInfo(local);
  }, [isConceptId, local]);

  const handleBlur = useCallback(() => {
    if (local !== (value || '')) {
      onChange(rowIdx, colName, local);
    }
    setEditing(false);
  }, [local, value, rowIdx, colName, onChange]);

  const handleClick = useCallback((e) => {
    if ((e.ctrlKey || e.metaKey) && local) {
      e.preventDefault();
      navigator.clipboard.writeText(String(local));
      setCopied(true);
      setTimeout(() => setCopied(false), 500);
    } else {
      setEditing(true);
    }
  }, [local]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
    }
  }, [editing]);

  const copyFlash = copied ? 'bg-blue-100' : '';

  // Show concept name display when: isConceptId, not editing, and concept resolves.
  // The container allows the cell to grow vertically — long concept names
  // wrap onto multiple lines instead of widening the column. Single-line
  // values still occupy a single COL_ROW_HEIGHT row.
  if (isConceptId && !editing && conceptInfo) {
    return (
      <div
        className={`nodrag nowheel relative w-full ${copyFlash}`}
        style={{ minHeight: COL_ROW_HEIGHT, transition: 'background-color 0.15s' }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <span
          className="block w-full text-center font-mono px-1 py-0.5 text-indigo-700 cursor-text"
          style={{
            fontSize: '12px',
            lineHeight: '1.25',
            whiteSpace: 'normal',
            wordBreak: 'break-word',
            overflowWrap: 'break-word',
          }}
          onClick={handleClick}
          title={`${conceptInfo.name} — Ctrl+Click to copy raw ID`}
        >
          {conceptInfo.name}
        </span>
        {hovered && <ConceptTooltip info={conceptInfo} conceptId={local} />}
      </div>
    );
  }

  return (
    <input
      ref={inputRef}
      className={`nodrag nowheel w-full bg-transparent border-0 outline-none font-mono px-0.5 text-gray-800 focus:bg-blue-50 text-center ${copyFlash}`}
      style={{ fontSize: '12px', height: COL_ROW_HEIGHT, transition: 'background-color 0.15s' }}
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onClick={(e) => {
        if ((e.ctrlKey || e.metaKey) && local) {
          e.preventDefault();
          navigator.clipboard.writeText(String(local));
          setCopied(true);
          setTimeout(() => setCopied(false), 500);
        }
      }}
      onBlur={handleBlur}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.target.blur();
      }}
    />
  );
});

// Cached entries
const fieldConceptEntries = getAllFieldConceptEntries();
const domainConceptEntries = getAllDomainConceptEntries();

function getResolverEntries(col) {
  if (col.polymorphicFK && col.polymorphicFK.role === 'field_resolver') {
    return fieldConceptEntries;
  }
  if (col.domainFK && col.domainFK.role === 'domain_resolver') {
    return domainConceptEntries;
  }
  return null;
}

// PersonActionMenu: dropdown for per-person actions (dim/remove/highlight)
function PersonActionMenu({ personIdValue, personActionsStr, onSetPersonAction }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  // Derive current action for this person from the serialized string
  const currentAction = useMemo(() => {
    if (!personActionsStr) return null;
    for (const entry of personActionsStr.split(',')) {
      if (!entry) continue;
      const [pid, action] = entry.split(':');
      if (pid === personIdValue) return action;
    }
    return null;
  }, [personActionsStr, personIdValue]);

  const hasAction = !!currentAction;

  // Close on click outside
  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const handleAction = useCallback((action) => {
    // Toggle off if same action is already active
    if (currentAction === action) {
      onSetPersonAction(personIdValue, null);
    } else {
      onSetPersonAction(personIdValue, action);
    }
    setOpen(false);
  }, [currentAction, personIdValue, onSetPersonAction]);

  const handleRestore = useCallback(() => {
    onSetPersonAction(personIdValue, null);
    setOpen(false);
  }, [personIdValue, onSetPersonAction]);

  // Icon colors based on active action
  const iconColor = currentAction === 'dim' ? 'text-violet-600'
    : currentAction === 'remove' ? 'text-red-500'
    : currentAction === 'highlight' ? 'text-emerald-600'
    : 'text-gray-300';

  const iconVisibility = hasAction ? 'opacity-100' : 'opacity-0 group-hover:opacity-100';

  return (
    <div ref={menuRef} className="nodrag absolute left-0 top-0 z-20" onClick={(e) => e.stopPropagation()}>
      <button
        className={`px-1 cursor-pointer ${iconColor} ${iconVisibility} hover:text-gray-600`}
        style={{ fontSize: '10px', lineHeight: `${COL_ROW_HEIGHT}px` }}
        onClick={() => setOpen((p) => !p)}
        title={`Person ${personIdValue} actions`}
      >
        {hasAction ? '●' : '○'}
      </button>
      {open && (
        <div
          className="absolute left-0 top-full mt-0.5 w-48 bg-white rounded shadow-lg border border-gray-200 py-1 z-50"
          style={{ fontSize: '11px' }}
        >
          {hasAction && (
            <>
              <button
                className="w-full text-left px-3 py-1.5 hover:bg-gray-100 text-gray-600 flex items-center gap-2 cursor-pointer"
                onClick={handleRestore}
              >
                <span className="w-3 text-center">↩</span>
                Restore
              </button>
              <div className="border-t border-gray-200 my-0.5" />
            </>
          )}
          <button
            className="w-full text-left px-3 py-1.5 hover:bg-violet-50 text-violet-700 flex items-center gap-2 cursor-pointer"
            onClick={() => handleAction('dim')}
          >
            <span className="w-3 text-center">{currentAction === 'dim' ? '●' : '○'}</span>
            Dim Person's Records
          </button>
          <button
            className="w-full text-left px-3 py-1.5 hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
            onClick={() => handleAction('remove')}
          >
            <span className="w-3 text-center">{currentAction === 'remove' ? '●' : '○'}</span>
            Hide Person's Records
          </button>
          <button
            className="w-full text-left px-3 py-1.5 hover:bg-emerald-50 text-emerald-700 flex items-center gap-2 cursor-pointer"
            onClick={() => handleAction('highlight')}
          >
            <span className="w-3 text-center">{currentAction === 'highlight' ? '●' : '○'}</span>
            Highlight Only This Person
          </button>
        </div>
      )}
    </div>
  );
}


// Tiny colored-dot badge that shows a TableNode's data-quality status.
// Hover surfaces the list of issues via the native title tooltip.
function QualityDot({ quality }) {
  if (!quality || quality.status === 'ok') return null;
  const color =
    quality.status === 'error' ? '#ef4444' :   // red-500
    quality.status === 'warn' ? '#f59e0b' :    // amber-500
    '#10b981';                                  // emerald-500
  const label = quality.status === 'error' ? 'Data quality: errors'
              : quality.status === 'warn' ? 'Data quality: warnings'
              : 'Data quality: ok';
  const detail = (quality.issues || []).join('\n');
  return (
    <span
      className="inline-block rounded-full ml-1.5 shrink-0 cursor-help"
      style={{
        width: 9, height: 9, backgroundColor: color,
        boxShadow: '0 0 0 1.5px rgba(255,255,255,0.85)',
      }}
      title={`${label}${detail ? '\n\n' + detail : ''}`}
      aria-label={label}
    />
  );
}

function TableNode({ id, data }) {
  const { schema, rows = [], isTableDimmed, isTracerDimmed, flipped, dimmedRowStr, personRowActions, personActionsStr, highlightedPersonId, incomingCountsByRow, tableQuality, isolatedRowIdx, onIsolateIncoming, onSetPersonAction, onToggleTableDim, onToggleRowDim, onRowDeleted, onStartTrace } = data;

  // Parse dimmedRowStr back to a Set for O(1) lookups
  const dimmedRowIndices = useMemo(() => {
    if (!dimmedRowStr) return new Set();
    return new Set(dimmedRowStr.split(',').map(Number));
  }, [dimmedRowStr]);

  // Build per-row action map from personRowActions array
  const rowPersonState = useMemo(() => {
    const byRow = {};
    for (const { rowIdx, action } of (personRowActions || [])) {
      byRow[rowIdx] = action;
    }
    return byRow;
  }, [personRowActions]);

  /**
   * Chain positions for self-referencing FK columns. Defensive: any error
   * in the computation degrades to "no chain info", so the table still
   * renders even on malformed data.
   */
  const chainInfo = useMemo(() => {
    try {
      if (!schema?.columns || !schema.primaryKey) return null;
      const selfRefCol = schema.columns.find(
        (c) => c && c.fk && c.fk.table === schema.tableName
      );
      if (!selfRefCol || !selfRefCol.name) return null;

      const pkCol = schema.primaryKey;
      const pkToIdx = {};
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r.values) continue;
        const pk = r.values[pkCol];
        if (pk != null && String(pk).trim() !== '') {
          pkToIdx[String(pk).trim()] = i;
        }
      }

      const positions = new Array(rows.length).fill(0);
      const stack = new Set();
      function depthOf(i) {
        if (positions[i] !== 0) return positions[i];
        if (stack.has(i)) { positions[i] = 1; return 1; }
        stack.add(i);
        const r = rows[i];
        const prevVal = r && r.values ? r.values[selfRefCol.name] : null;
        const prevTrim = prevVal != null ? String(prevVal).trim() : '';
        if (prevTrim === '') { positions[i] = 1; stack.delete(i); return 1; }
        const prevIdx = pkToIdx[prevTrim];
        if (prevIdx === undefined || prevIdx === i) {
          positions[i] = 1; stack.delete(i); return 1;
        }
        const d = depthOf(prevIdx) + 1;
        positions[i] = d;
        stack.delete(i);
        return d;
      }
      for (let i = 0; i < rows.length; i++) depthOf(i);

      let maxPosition = 0;
      for (const p of positions) if (p > maxPosition) maxPosition = p;
      return { positions, maxPosition, columnName: selfRefCol.name };
    } catch (err) {
      // If anything goes sideways, silently degrade: no chips, table renders normally.
      // eslint-disable-next-line no-console
      console.warn('[TableNode] chainInfo computation failed:', err);
      return null;
    }
  }, [rows, schema]);

  /**
   * Color along the chain ribbon (teal → indigo → magenta). Position is
   * 1-indexed; max is the length of the longest chain in the table.
   */
  function chainRibbonColor(pos, max) {
    if (!max || max <= 1) return '#0d63b5';
    const t = (pos - 1) / (max - 1); // 0..1
    // hue from ~180 (teal) to ~280 (purple)
    const hue = 180 + t * 100;
    return `hsl(${Math.round(hue)}, 65%, 50%)`;
  }
  const { getColor, getColorLight, setColor } = useTableColors();
  const tableColor = getColor(schema.tableName);
  const tableColorLight = getColorLight(schema.tableName);
  const { updateNodeData } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const rowCountRef = useRef(0);
  const colorInputRef = useRef(null);

  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Alt+scroll adjusts max stem length for this table's edges
  const handleWheel = useCallback((e) => {
    if (!e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY > 0 ? -5 : 5;
    const current = data.stemLength || 40;
    const next = Math.max(10, Math.min(200, current + delta));
    if (next !== current) updateNodeData(id, { stemLength: next });
  }, [id, data.stemLength, updateNodeData]);

  const toggleFlipped = useCallback(() => {
    updateNodeData(id, { flipped: !flipped });
    setTimeout(() => updateNodeInternals(id), 0);
  }, [id, flipped, updateNodeData, updateNodeInternals]);

  const hasPK = !!schema.primaryKey;
  const hasFKs = hasAnyFK(schema);
  // Color-coding for self-referencing FK cells
  // Map: { "rowIdx-colName": color } — both FK source cells and PK target cells
  const SELF_REF_PALETTE = [
    { bg: '#dbeafe', border: '#3b82f6' },  // blue
    { bg: '#dcfce7', border: '#22c55e' },  // green
    { bg: '#fef3c7', border: '#f59e0b' },  // amber
    { bg: '#fce7f3', border: '#ec4899' },  // pink
    { bg: '#ede9fe', border: '#8b5cf6' },  // violet
    { bg: '#ccfbf1', border: '#14b8a6' },  // teal
    { bg: '#ffedd5', border: '#f97316' },  // orange
    { bg: '#f3e8ff', border: '#a855f7' },  // purple
  ];
  const selfRefCellColors = useMemo(() => {
    if (!schema.primaryKey || rows.length === 0) return {};
    const pkCol = schema.primaryKey;
    const selfRefCols = schema.columns.filter((c) => c.fk && c.fk.table === schema.tableName);
    if (selfRefCols.length === 0) return {};

    // Build PK index: value → rowIdx
    const pkValToRow = {};
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i].values[pkCol];
      if (v != null && String(v).trim() !== '') pkValToRow[String(v).trim()] = i;
    }

    // Group by target: { targetRowIdx → [{ srcRowIdx, fkColName }] }
    const targetGroups = {};
    for (const fkCol of selfRefCols) {
      for (let srcIdx = 0; srcIdx < rows.length; srcIdx++) {
        const fkVal = rows[srcIdx].values[fkCol.name];
        if (fkVal == null || String(fkVal).trim() === '') continue;
        const tgtIdx = pkValToRow[String(fkVal).trim()];
        if (tgtIdx === undefined || tgtIdx === srcIdx) continue;
        if (!targetGroups[tgtIdx]) targetGroups[tgtIdx] = [];
        targetGroups[tgtIdx].push({ srcIdx, fkColName: fkCol.name });
      }
    }

    // Assign colors per unique target, build cell color map
    const colorMap = {};
    const targets = Object.keys(targetGroups).sort((a, b) => Number(a) - Number(b));
    for (let i = 0; i < targets.length; i++) {
      const tgtIdx = targets[i];
      const entry = SELF_REF_PALETTE[i % SELF_REF_PALETTE.length];
      // Color the target's PK cell
      colorMap[`${tgtIdx}-${pkCol}`] = entry;
      // Color each source's FK cell
      for (const { srcIdx, fkColName } of targetGroups[tgtIdx]) {
        colorMap[`${srcIdx}-${fkColName}`] = entry;
      }
    }
    return colorMap;
  }, [schema, rows]);

  const visibleColumns = useMemo(() => {
    if (expanded) return schema.columns;
    return getCondensedColumns(schema.columns);
  }, [schema.columns, expanded]);

  const totalCols = schema.columns.length;
  const shownCols = visibleColumns.length;
  const canToggle = shownCols < totalCols;

  // Fixed label-column width across every TableNode. Column names that don't
  // fit at the rendered font size truncate with ellipsis; the cell's title
  // attribute carries the full name on hover.
  const labelColWidth = LABEL_COL_WIDTH;

  // Per-rendered-column widths. Rows hidden by personRowActions='remove'
  // contribute 0 width so the outer table shrinks instead of leaving a
  // visible gap. PERSON keeps its slot for the restore menu. The array
  // stays index-aligned with `rows` so xOffsets and <th key={rowIdx}>
  // remain consistent.
  const dataColWidths = useMemo(() => {
    const isPersonTable = schema.tableName === 'PERSON';
    return rows.map((row, idx) => {
      const rowAction = rowPersonState[idx];
      if (rowAction === 'remove') return 0;
      let longest = 0;
      for (const col of visibleColumns) {
        const val = row.values[col.name];
        if (val == null) continue;
        const len = String(val).length;
        if (len > longest) longest = len;
      }
      const computed = Math.round(longest * CHAR_WIDTH + 16);
      return Math.max(DATA_COL_MIN, Math.min(DATA_COL_MAX, computed));
    });
  }, [rows, visibleColumns, rowPersonState, schema.tableName]);

  // Sum of per-row widths, falling back to DATA_COL_MIN when no row
  // contributes width (empty table OR every row hidden by person-action).
  const totalDataWidth = useMemo(() => {
    const sum = dataColWidths.reduce((a, b) => a + b, 0);
    return sum > 0 ? sum : DATA_COL_MIN;
  }, [dataColWidths]);

  // Total table width.
  const totalWidth = labelColWidth + totalDataWidth;

  const addRow = useCallback(() => {
    rowCountRef.current += 1;
    const newRow = {
      rowId: `${id}-row-${Date.now()}-${rowCountRef.current}`,
      values: {},
    };
    const updatedRows = [...rows, newRow];
    updateNodeData(id, { rows: updatedRows });
    setTimeout(() => updateNodeInternals(id), 0);
  }, [id, rows, updateNodeData, updateNodeInternals]);

  const deleteRow = useCallback((rowIdx) => {
    const updatedRows = rows.filter((_, i) => i !== rowIdx);
    updateNodeData(id, { rows: updatedRows });
    onRowDeleted?.(schema.tableName, rowIdx);
    setTimeout(() => updateNodeInternals(id), 0);
  }, [id, rows, updateNodeData, updateNodeInternals, onRowDeleted, schema.tableName]);

  const updateCell = useCallback((rowIdx, colName, value) => {
    const updatedRows = rows.map((row, i) => {
      if (i !== rowIdx) return row;
      return { ...row, values: { ...row.values, [colName]: value } };
    });
    updateNodeData(id, { rows: updatedRows });
  }, [id, rows, updateNodeData]);

  const handleColorClick = useCallback(() => {
    colorInputRef.current?.click();
  }, []);

  const handleColorChange = useCallback((e) => {
    setColor(schema.tableName, e.target.value);
  }, [schema.tableName, setColor]);

  const toggleExpanded = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, []);

  // Key columns shown in collapsed mode
  const keyColumns = useMemo(() => {
    return schema.columns.filter(isKeyColumn);
  }, [schema.columns]);

  // Handle positions: target handles on top, source handles on bottom, offset per data column
  // Each data row maps to a horizontal position above/below the card
  const handleTopY = 0;

  // ── Collapsed render path ──────────────────────────────────────────
  if (collapsed) {
    // Ensure header controls (color picker + name + DIM + row count + expand) always fit
    const minHeaderWidth = schema.tableName.length * CHAR_WIDTH + 180;
    const collapsedWidth = Math.max(labelColWidth + 20, minHeaderWidth);
    return (
      <div
        className="bg-white rounded-lg shadow-lg border-2 border-gray-300 relative"
        style={{ width: collapsedWidth, opacity: isTracerDimmed ? 0.35 : 1, transition: 'opacity 0.3s ease' }}
        onWheel={handleWheel}
      >
        {/* Header */}
        <div
          className="text-white px-3 py-1.5 rounded-t-lg flex items-center justify-between cursor-grab relative overflow-hidden"
          style={{ backgroundColor: tableColor, height: HEADER_HEIGHT }}
        >
          {isTableDimmed && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: 'repeating-linear-gradient(135deg, transparent, transparent 4px, rgba(255,255,255,0.25) 4px, rgba(255,255,255,0.25) 8px)',
              }}
            />
          )}
          <div className="flex items-center gap-2 relative z-10">
            <button
              className="nodrag w-5 h-5 rounded-full border-2 border-white/50 hover:border-white cursor-pointer shrink-0"
              style={{ backgroundColor: tableColor }}
              onClick={handleColorClick}
              title="Change table color"
            />
            <input
              ref={colorInputRef}
              type="color"
              value={tableColor}
              onChange={handleColorChange}
              className="sr-only"
              tabIndex={-1}
            />
            <span className="font-bold text-sm tracking-wide">{schema.tableName}</span>
            <QualityDot quality={tableQuality} />
          </div>
          <div className="flex items-center gap-1.5 relative z-10">
            <button
              className={`nodrag font-mono px-1.5 py-0.5 rounded border cursor-pointer ${
                isTableDimmed
                  ? 'bg-white/30 border-white/70 text-white'
                  : 'border-white/30 text-white/70 hover:text-white hover:border-white/60'
              }`}
              style={{ fontSize: '9px' }}
              onClick={() => onToggleTableDim?.(schema.tableName)}
              title={isTableDimmed ? 'Restore table edges' : 'Dim all edges for this table'}
            >
              {isTableDimmed ? '◉ DIM' : '○ DIM'}
            </button>
            <span className="text-white/60 text-xs">{rows.length}r</span>
            <button
              className="nodrag text-white/70 hover:text-white font-mono px-1 py-0.5 rounded border border-white/30 hover:border-white/60 cursor-pointer"
              style={{ fontSize: '9px' }}
              onClick={toggleCollapsed}
              title="Expand table"
            >
              ▸
            </button>
          </div>
        </div>
        {/* Key columns list — labels only, no data */}
        <div className="px-1 py-1">
          {keyColumns.map((col) => (
            <div
              key={col.name}
              className="flex items-center font-mono text-gray-500 whitespace-nowrap"
              style={{ fontSize: '11px', height: COL_ROW_HEIGHT - 4, paddingLeft: 4 }}
            >
              <span className="truncate">{col.name}</span>
              {col.isPK && (
                <span
                  className="ml-1 font-bold px-0.5 rounded text-white shrink-0"
                  style={{ backgroundColor: tableColor, fontSize: '8px' }}
                >
                  PK
                </span>
              )}
              <ColumnBadge col={col} getColor={getColor} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ── Normal (expanded) render path ──────────────────────────────────
  // Pre-compute the x-center of each rendered data column so handle positions
  // line up with per-row column widths.
  const xOffsets = (() => {
    const out = new Array(dataColWidths.length);
    let acc = labelColWidth;
    for (let i = 0; i < dataColWidths.length; i++) {
      out[i] = acc + dataColWidths[i] / 2;
      acc += dataColWidths[i];
    }
    return out;
  })();
  return (
    <div
      className="bg-white rounded-lg shadow-lg border-2 border-gray-300 relative"
      style={{ width: totalWidth, opacity: isTracerDimmed ? 0.35 : 1, transition: 'opacity 0.3s ease' }}
      onWheel={handleWheel}
    >
      {/* Handles — flipped swaps source/target positions */}
      {rows.map((_, rowIdx) => {
        // Skip handles for removed rows
        const rowAction = rowPersonState[rowIdx] || null;
        if (rowAction === 'remove') return null;

        const xOffset = xOffsets[rowIdx];
        const sourcePos = flipped ? Position.Bottom : Position.Top;
        const targetPos = flipped ? Position.Top : Position.Bottom;

        return (
          <div key={`handles-${rowIdx}`}>
            {hasFKs && (
              <Handle
                type="source"
                position={sourcePos}
                id={`${schema.tableName}-source-row-${rowIdx}`}
                style={{
                  left: xOffset,
                  ...(flipped ? { bottom: -6 } : { top: handleTopY }),
                  width: 12,
                  height: 12,
                  background: '#9ca3af',
                  border: '2px solid #6b7280',
                  borderRadius: '50%',
                }}
              />
            )}
            {hasPK && (
              <Handle
                type="target"
                position={targetPos}
                id={`${schema.tableName}-target-row-${rowIdx}`}
                style={{
                  left: xOffset,
                  ...(flipped ? { top: handleTopY } : { bottom: -6 }),
                  width: 12,
                  height: 12,
                  background: tableColor,
                  border: `2px solid ${tableColor}`,
                  borderRadius: '50%',
                }}
              />
            )}
          </div>
        );
      })}

      {/* Header */}
      <div
        className="text-white px-3 py-1.5 rounded-t-lg flex items-center justify-between cursor-grab relative overflow-hidden"
        style={{ backgroundColor: tableColor, height: HEADER_HEIGHT }}
      >
        {/* Diagonal stripe overlay when table is dimmed */}
        {isTableDimmed && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'repeating-linear-gradient(135deg, transparent, transparent 4px, rgba(255,255,255,0.25) 4px, rgba(255,255,255,0.25) 8px)',
            }}
          />
        )}
        <div className="flex items-center gap-2 relative z-10">
          <button
            className="nodrag w-5 h-5 rounded-full border-2 border-white/50 hover:border-white cursor-pointer shrink-0"
            style={{ backgroundColor: tableColor }}
            onClick={handleColorClick}
            title="Change table color"
          />
          <input
            ref={colorInputRef}
            type="color"
            value={tableColor}
            onChange={handleColorChange}
            className="sr-only"
            tabIndex={-1}
          />
          <span className="font-bold text-sm tracking-wide">{schema.tableName}</span>
            <QualityDot quality={tableQuality} />
        </div>
        <div className="flex items-center gap-1.5 relative z-10">
          <button
            className={`nodrag font-mono px-1.5 py-0.5 rounded border cursor-pointer ${
              isTableDimmed
                ? 'bg-white/30 border-white/70 text-white'
                : 'border-white/30 text-white/70 hover:text-white hover:border-white/60'
            }`}
            style={{ fontSize: '9px' }}
            onClick={() => onToggleTableDim?.(schema.tableName)}
            title={isTableDimmed ? 'Restore table edges' : 'Dim all edges for this table'}
          >
            {isTableDimmed ? '◉ DIM' : '○ DIM'}
          </button>
          <span className="text-white/60 text-xs">{rows.length} rows</span>
          {canToggle && (
            <button
              className="nodrag text-white/70 hover:text-white font-mono px-1 py-0.5 rounded border border-white/30 hover:border-white/60"
              style={{ fontSize: '9px' }}
              onClick={toggleExpanded}
              title={expanded ? 'Condense columns' : 'Expand all columns'}
            >
              {expanded ? `[-] ${totalCols}` : `[+] ${shownCols}/${totalCols}`}
            </button>
          )}
          <button
            className={`nodrag font-mono px-1.5 py-0.5 rounded border cursor-pointer ${
              flipped
                ? 'bg-white/30 border-white/70 text-white'
                : 'border-white/30 text-white/70 hover:text-white hover:border-white/60'
            }`}
            style={{ fontSize: '9px' }}
            onClick={toggleFlipped}
            title={flipped ? 'Handles: source=bottom, target=top (click to reset)' : 'Flip handle orientation'}
          >
            {flipped ? '⇅' : '⇵'}
          </button>
          <button
            className="nodrag text-white/70 hover:text-white font-mono px-1 py-0.5 rounded border border-white/30 hover:border-white/60 cursor-pointer"
            style={{ fontSize: '9px' }}
            onClick={toggleCollapsed}
            title="Collapse table"
          >
            ▾
          </button>
        </div>
      </div>

      {/* Transposed grid: columns as rows, data rows as columns */}
      <div className="nowheel overflow-x-auto">
        <table className="border-collapse w-full" style={{ tableLayout: 'fixed' }}>
          {/* Column header row showing data row indices */}
          <thead>
            <tr className="border-b border-gray-200">
              <th
                className="text-left px-1 font-semibold text-gray-500 bg-gray-50 border-r border-gray-200 sticky left-0 z-10"
                style={{ width: labelColWidth, height: COL_ROW_HEIGHT, fontSize: '12px' }}
              >
                Column
              </th>
              {rows.map((row, rowIdx) => {
                const isRowDimmed = dimmedRowIndices?.has(rowIdx);
                const rowAction = rowPersonState[rowIdx] || null;
                const isPersonTable = schema.tableName === 'PERSON';
                const personIdValue = isPersonTable ? row.values[schema.primaryKey] : null;
                const isImplicitlyDimmed = !rowAction && highlightedPersonId;

                // Skip removed rows entirely. PERSON used to keep its headers
                // so the in-row PersonActionMenu could be used to restore, but
                // the Participants dropdown is the canonical restore path —
                // leaving 25 red strikethrough placeholders for hidden patients
                // was just visual noise.
                if (rowAction === 'remove') return null;

                const isRemoved = false;

                const thClass = isRemoved
                  ? 'bg-red-50 text-red-300 line-through'
                  : rowAction === 'dim'
                    ? 'bg-violet-100 text-violet-800 font-bold'
                    : rowAction === 'highlight'
                      ? 'bg-emerald-100 text-emerald-800 font-bold'
                      : isImplicitlyDimmed
                        ? 'bg-gray-100 text-gray-400'
                        : isRowDimmed
                          ? 'bg-amber-100 text-amber-800 font-bold'
                          : 'text-gray-500 bg-gray-50 hover:bg-gray-100';

                const chainPos = chainInfo?.positions?.[rowIdx] || 0;
                const incomingCount = incomingCountsByRow?.[rowIdx] || 0;
                const showChainChip = chainInfo && chainInfo.maxPosition > 1 && chainPos > 0;
                const showMergeBadge = incomingCount >= 2;

                const safeColWidth = dataColWidths[rowIdx] ?? DATA_COL_MIN;
                const hasChips = showChainChip || showMergeBadge;
                return (
                  <th
                    key={rowIdx}
                    className={`text-center border-r border-gray-100 group relative cursor-pointer select-none ${thClass}`}
                    // No fixed height — the cell grows when chips are stacked
                    // below R# so we don't clip them. Uses min-height so rows
                    // without chips still occupy COL_ROW_HEIGHT.
                    style={{ width: safeColWidth, minHeight: COL_ROW_HEIGHT, fontSize: '12px', verticalAlign: 'top', paddingTop: 2, paddingBottom: hasChips ? 4 : 0 }}
                    onClick={isRemoved ? undefined : (e) => {
                      if (e.shiftKey) {
                        onStartTrace?.(schema.tableName, rowIdx);
                      } else {
                        onToggleRowDim?.(schema.tableName, rowIdx);
                      }
                    }}
                    title={isRemoved ? `Person ${personIdValue} hidden — click ● to restore` : `Click: dim this row's edges · Shift+click: isolate this record's full FK chain (animated trace, dims unrelated tables; Esc to cancel)${showChainChip ? ` · chain position ${chainPos}/${chainInfo.maxPosition} via ${chainInfo.columnName}` : ''}${showMergeBadge ? ` · ${incomingCount} incoming edge${incomingCount === 1 ? '' : 's'}` : ''}`}
                  >
                    <div className="leading-none">R{rowIdx}</div>
                    {hasChips && (
                      <div className="flex flex-wrap justify-center gap-0.5 mt-1 leading-none">
                        {showChainChip && (
                          <span
                            className="inline-block font-mono font-bold rounded px-1 text-white"
                            style={{
                              fontSize: '8.5px',
                              backgroundColor: chainRibbonColor(chainPos, chainInfo.maxPosition),
                              lineHeight: 1.4,
                            }}
                            title={`Chain ${chainPos} of ${chainInfo.maxPosition} via ${chainInfo.columnName}`}
                          >
                            ↺{chainPos}/{chainInfo.maxPosition}
                          </span>
                        )}
                        {showMergeBadge && (() => {
                          const isolated = isolatedRowIdx === rowIdx;
                          return (
                            <button
                              type="button"
                              className="nodrag inline-block font-mono font-bold rounded-full px-1.5 text-white cursor-pointer"
                              style={{
                                fontSize: '8.5px',
                                backgroundColor: isolated ? '#dc2626' : '#0d63b5',
                                lineHeight: 1.4,
                                border: isolated ? '1px solid #fff' : 'none',
                                boxShadow: isolated ? '0 0 0 1.5px #dc2626' : 'none',
                              }}
                              title={
                                isolated
                                  ? `Isolated: showing only the ${incomingCount} edge${incomingCount === 1 ? '' : 's'} into this row. Click again or press Esc to clear.`
                                  : `${incomingCount} incoming edges resolve to this row. Click to isolate (dim all other edges).`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                onIsolateIncoming?.(schema.tableName, rowIdx);
                              }}
                            >
                              {incomingCount}↘
                            </button>
                          );
                        })()}
                      </div>
                    )}
                    {isPersonTable && personIdValue && (
                      <PersonActionMenu
                        personIdValue={personIdValue}
                        personActionsStr={personActionsStr}
                        onSetPersonAction={onSetPersonAction}
                      />
                    )}
                    {!isRemoved && (
                      <button
                        className="nodrag absolute right-0 top-0 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 px-1 cursor-pointer"
                        style={{ fontSize: '12px' }}
                        onClick={(e) => { e.stopPropagation(); deleteRow(rowIdx); }}
                        title="Delete row"
                      >
                        x
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleColumns.map((col) => {
              const resolverEntries = getResolverEntries(col);
              return (
                <tr
                  key={col.name}
                  className="border-b border-gray-100 hover:bg-gray-50/50"
                  // minHeight lets the row grow when any cell wraps; rows
                  // with single-line values still occupy COL_ROW_HEIGHT.
                  style={{ minHeight: COL_ROW_HEIGHT }}
                >
                  {/* Column label cell — sticky left */}
                  <td
                    className="px-1 font-mono text-gray-700 whitespace-nowrap border-r border-gray-200 sticky left-0 z-10"
                    style={{
                      fontSize: '12px',
                      width: labelColWidth,
                      backgroundColor: col.isPK ? tableColorLight : '#fff',
                    }}
                    title={col.name}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center min-w-0">
                        <span className="truncate" style={{ maxWidth: labelColWidth - 50 }}>{col.name}</span>
                        {col.isPK && (
                          <span
                            className="ml-1 font-bold px-0.5 rounded text-white shrink-0"
                            style={{ backgroundColor: tableColor, fontSize: '8px' }}
                          >
                            PK
                          </span>
                        )}
                        <ColumnBadge col={col} getColor={getColor} />
                      </div>
                      <span className="text-gray-400 font-sans ml-1 shrink-0" style={{ fontSize: '8px' }}>
                        {col.type}
                      </span>
                    </div>
                  </td>
                  {/* Data cells — one per data row */}
                  {rows.map((row, rowIdx) => {
                    const rowAction = rowPersonState[rowIdx] || null;
                    const isImplicitlyDimmed = !rowAction && highlightedPersonId;

                    // Skip removed rows
                    if (rowAction === 'remove') return null;

                    const cellOpacity = rowAction === 'dim' ? 0.35
                      : rowAction === 'highlight' ? 1
                      : isImplicitlyDimmed ? 0.35
                      : 1;

                    // Self-ref cell color takes priority over default PK background
                    const selfRefEntry = selfRefCellColors[`${rowIdx}-${col.name}`];
                    const cellBg = rowAction === 'highlight'
                      ? 'rgba(16, 185, 129, 0.08)'
                      : selfRefEntry ? selfRefEntry.bg : (col.isPK ? tableColorLight : undefined);

                    // Build self-ref border pulse style
                    const selfRefStyle = {};
                    if (selfRefEntry) {
                      ensureSelfRefPulseStyle();
                      const dimColor = selfRefEntry.border + '4D'; // 30% opacity hex
                      selfRefStyle.borderLeft = `3px solid ${selfRefEntry.border}`;
                      selfRefStyle['--sr-color'] = selfRefEntry.border;
                      selfRefStyle['--sr-color-dim'] = dimColor;
                      selfRefStyle.animation = 'self-ref-pulse 3.5s ease-in-out infinite';
                    }

                    return (
                      <td
                        key={rowIdx}
                        className="border-r border-gray-100"
                        style={{
                          width: dataColWidths[rowIdx] ?? DATA_COL_MIN,
                          backgroundColor: cellBg,
                          opacity: cellOpacity,
                          transition: 'opacity 0.2s ease',
                          ...selfRefStyle,
                        }}
                      >
                        {resolverEntries ? (
                          <ResolverSelect
                            value={row.values[col.name] || ''}
                            colName={col.name}
                            rowIdx={rowIdx}
                            onChange={updateCell}
                            entries={resolverEntries}
                          />
                        ) : (
                          <Cell
                            value={row.values[col.name] || ''}
                            colName={col.name}
                            rowIdx={rowIdx}
                            onChange={updateCell}
                            isConceptId={isConceptIdColumn(col)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer */}

      {/* Footer */}
      <div
        className="px-3 border-t-2 border-gray-200 flex items-center justify-between"
        style={{ height: FOOTER_HEIGHT }}
      >
        <button
          className="nodrag text-xs text-blue-600 hover:text-blue-800 font-semibold"
          onClick={addRow}
        >
          + Add Row
        </button>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-gray-400">
            {shownCols}/{totalCols} cols
          </span>
          {canToggle && (
            <button
              className="nodrag text-xs text-gray-500 hover:text-gray-700 font-mono"
              onClick={toggleExpanded}
            >
              {expanded ? '[-]' : '[+]'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(TableNode, (prev, next) => {
  const p = prev.data;
  const n = next.data;
  return (
    p.rows === n.rows &&
    p.schema === n.schema &&
    p.isTableDimmed === n.isTableDimmed &&
    p.isTracerDimmed === n.isTracerDimmed &&
    p.dimmedRowStr === n.dimmedRowStr &&
    p.personActionsStr === n.personActionsStr &&
    p.highlightedPersonId === n.highlightedPersonId &&
    p.incomingCountsByRow === n.incomingCountsByRow &&
    p.tableQuality === n.tableQuality &&
    p.isolatedRowIdx === n.isolatedRowIdx &&
    p.onIsolateIncoming === n.onIsolateIncoming &&
    p.flipped === n.flipped
  );
});
