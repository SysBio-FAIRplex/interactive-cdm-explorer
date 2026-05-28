import { useState, useCallback, useMemo, useEffect, useRef, memo } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Panel,
  useNodesState,
  useReactFlow,
  useStore,
} from '@xyflow/react';
import TableToggle from './components/TableToggle';
import ParticipantToggle from './components/ParticipantToggle';
import SetSelector from './components/SetSelector';
import VisitToggle from './components/VisitToggle';
import TableNode from './components/TableNode';
import DimmableEdge from './components/DimmableEdge';
import SelfRefEdge from './components/SelfRefEdge';
import EdgeLegend from './components/EdgeLegend';
import DataUpload from './components/DataUpload';
import ErdHelpButton from './components/ErdHelpButton';
import { useToast } from './components/Toast';
import { useEdgeResolution } from './hooks/useEdgeResolution';
import { useConnectionTracer } from './hooks/useConnectionTracer';
import { useSessionPersistence, serializeNodes } from './hooks/useSessionPersistence';
import { useDefaultDataLoader } from './hooks/useDefaultDataLoader';
import { useDictionaryLoader } from './hooks/useDictionaryLoader';
import { getTableSet, getTableSchema } from './utils/schemaLoader';
import { getTableColor, POLYMORPHIC_COLOR, TableColorProvider } from './utils/tableColors';
import { mergeRawTableData } from './utils/rawTableData';
import { buildPersonIdMap } from './utils/patientAttribution';
import { validateData, reportStatusFingerprint } from './utils/dataValidator';
import Tabs from './components/Tabs';
// ⚠ DISABLED tabs — imports kept commented for future restoration:
// import { AboutPlaceholder } from './components/tabs/Placeholders';
// import LinkageTab from './components/tabs/LinkageTab';
// import CoverageTab from './components/tabs/CoverageTab';  // ⚠ DISABLED — see TABS comment
import DictionaryTab from './components/tabs/DictionaryTab';
import QueryTab from './components/tabs/QueryTab';

// Top-level tab definitions. Order = display order.
// ────────────────────────────────────────────────────────────────────────
// DISABLED TABS — restore by un-commenting and re-adding to TABS array.
//
//   - 'coverage': Coverage heatmap. Disabled because (a) the per-patient
//                 column was stuck on a single patient (likely the default
//                 single-patient view state leaking in), and (b) the table
//                 axis only included canonical OMOP tables — custom
//                 extension tables (ASSAY, FILE_ASSET, PROVIDER) were
//                 missing. Needs a rewrite that uses the full visible
//                 schema and the unfiltered patient set, not the canvas's
//                 currently-selected patient.
//
//   - 'linkage':  Linkage tab. Disabled because the intact/dangling/
//                 resolver-missing classification was returning wrong
//                 counts. Likely cause: the polymorphic-chain resolver
//                 in utils/linkage.js doesn't handle the FACT_RELATIONSHIP
//                 + visit_occurrence_id bridge used in the case_*_full_bridge
//                 examples. Needs a rewrite of the chain walker before
//                 surfacing these numbers to users.
//
//   - 'about':    Placeholder About tab — never had real content. Removed
//                 until there's something to put in it.
// ────────────────────────────────────────────────────────────────────────
const TABS = [
  { id: 'erd', label: 'ERD' },
  // { id: 'coverage', label: 'Coverage' },  // ⚠ DISABLED — patient + table axes broken (see above)
  // { id: 'linkage', label: 'Linkage' },    // ⚠ DISABLED — classification is wrong (see above)
  { id: 'query', label: 'Query' },
  { id: 'dictionary', label: 'Dictionary' },
  // { id: 'about', label: 'About' },         // ⚠ DISABLED — placeholder, no content
];

const nodeTypes = { tableNode: TableNode };
const edgeTypes = { dimmable: DimmableEdge, selfRef: SelfRefEdge };

// Selector: extract person_id per row for each table from ReactFlow store.
// Same stability pattern as useEdgeResolution — only recomputes when row data changes, not on drags.
//
// The actual chain-walking logic lives in utils/patientAttribution.js and reads
// each schema's `patientAttribution` declaration. This wrapper exists only so
// React Flow's useStore selector signature stays consistent.
function personIdMapSelector(state) {
  return buildPersonIdMap(state);
}

// Selector: extract stemLength per table from node data.
function stemLengthSelector(state) {
  const map = {};
  for (const n of state.nodes) {
    map[n.id] = n.data?.stemLength || 40;
  }
  return map;
}

function stemLengthEqual(a, b) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function flippedSelector(state) {
  const map = {};
  for (const n of state.nodes) {
    map[n.id] = !!n.data?.flipped;
  }
  return map;
}

function flippedEqual(a, b) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function personIdMapEqual(a, b) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    const aMap = a[key];
    const bMap = b[key];
    if (!bMap) return false;
    const aEntries = Object.keys(aMap);
    const bEntries = Object.keys(bMap);
    if (aEntries.length !== bEntries.length) return false;
    for (const idx of aEntries) {
      const av = aMap[idx];
      const bv = bMap[idx];
      if (Array.isArray(av) || Array.isArray(bv)) {
        if (!Array.isArray(av) || !Array.isArray(bv)) return false;
        if (av.length !== bv.length) return false;
        for (let i = 0; i < av.length; i++) {
          if (av[i] !== bv[i]) return false;
        }
      } else if (av !== bv) {
        return false;
      }
    }
  }
  return true;
}

// Resolve a personIdByRow value (string pid OR array of pids for multi-
// patient rows like FILE_ASSET) to an effective action by consulting
// personActions. For arrays: 'remove' iff EVERY listed patient is 'remove';
// 'dim' iff every listed patient is 'remove'/'dim' and at least one is
// 'dim'; otherwise null (row stays visible).
function resolvePersonAction(pidValue, personActions) {
  if (pidValue == null) return null;
  if (typeof pidValue === 'string') return personActions[pidValue] || null;
  if (!Array.isArray(pidValue) || pidValue.length === 0) return null;
  let allRemove = true;
  let allRemoveOrDim = true;
  let anyDim = false;
  for (const p of pidValue) {
    const a = personActions[p];
    if (a !== 'remove') allRemove = false;
    if (a !== 'remove' && a !== 'dim') allRemoveOrDim = false;
    if (a === 'dim') anyDim = true;
  }
  if (allRemove) return 'remove';
  if (allRemoveOrDim && anyDim) return 'dim';
  return null;
}

const EdgeStats = memo(function EdgeStats({ edges }) {
  const standard = edges.filter((e) => e.data?.fkType === 'standard').length;
  const poly = edges.filter((e) => e.data?.fkType === 'polymorphic').length;
  const fact = edges.filter((e) => e.data?.fkType === 'fact_relationship').length;

  if (edges.length === 0) return null;

  return (
    <Panel position="bottom-left">
      <div className="bg-white/90 backdrop-blur px-4 py-3 rounded-lg shadow text-sm border border-gray-200">
        <div className="font-semibold text-gray-700 mb-1">Edges: {edges.length}</div>
        {standard > 0 && <div className="text-gray-600">Standard FK: {standard}</div>}
        {poly > 0 && <div style={{ color: POLYMORPHIC_COLOR }}>Polymorphic: {poly}</div>}
        {fact > 0 && <div style={{ color: POLYMORPHIC_COLOR }}>Fact Relationship: {fact}</div>}
      </div>
    </Panel>
  );
}, (prev, next) => prev.edges.length === next.edges.length);

/**
 * Rebuilds React Flow nodes from serialized data (cached or from storage).
 * Re-hydrates schema from static definitions.
 */
function rebuildNodes(savedNodes) {
  return savedNodes
    .map((sn) => {
      const schema = getTableSchema(sn.id);
      if (!schema) return null;
      return {
        id: sn.id,
        type: 'tableNode',
        position: sn.position,
        data: { schema, rows: sn.rows || [], stemLength: sn.stemLength || 40, flipped: sn.flipped || false },
      };
    })
    .filter(Boolean);
}

function Flow() {
  const [selectedSetId, setSelectedSetId] = useState(null);
  const [currentSetDef, setCurrentSetDef] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  // App-level raw uploaded data, keyed by table. Independent of canvas state.
  // The ERD canvas continues to drive its visible-table node rows the same way
  // it does today; this store exists so future tabs (Coverage, Linkage, Query,
  // Dictionary) can read the full loaded dataset without going through React Flow.
  // Shape: { [TABLE_NAME]: [{ values: { col: val, ... } }, ...] }
  const [rawTableData, setRawTableData] = useState({});
  // Active top-level tab. ERD is the default; dashboard tabs (Coverage, Linkage,
  // Query, Dictionary, About) are placeholder content until each is ported.
  const [activeTab, setActiveTab] = useState('erd');
  // `person_id → display label` map. Auto-load fills it from filenames (e.g.,
  // person_01_AD1.json → "person_01_AD1"). Custom uploads usually won't have
  // labels; the tabs fall back to person_id when no label is set.
  const [patientLabels, setPatientLabels] = useState({});

  // Auto-load the bundled default dataset from /data/manifest.json on first
  // mount. Populates rawTableData (the dashboard tabs) without touching the
  // ERD canvas, which still requires explicit Upload File / Load Folder to
  // push rows into the editable nodes.
  // Stable callback (wraps stable setters) so useDefaultDataLoader's once-only
  // effect doesn't have to deal with a fresh function identity per render.
  const onDefaultLoaded = useCallback((bundled, labels) => {
    setRawTableData((prev) => mergeRawTableData(prev, bundled));
    if (labels && Object.keys(labels).length > 0) {
      setPatientLabels((prev) => ({ ...prev, ...labels }));
    }
  }, []);
  const defaultLoad = useDefaultDataLoader(onDefaultLoaded);
  const dictionary = useDictionaryLoader();
  const resolvedEdges = useEdgeResolution();
  const { tracerEdgeIds, drawnEdgeIds, chainEdgeIds, chainTables, isTracing, startTrace, cancelTrace } = useConnectionTracer();
  const { fitView } = useReactFlow();
  const restoredRef = useRef(false);
  const { addToast, ToastContainer } = useToast();

  // Global dim state: when true, all edges are dimmed except those in restoredEdgeIds
  const [globalDimmed, setGlobalDimmed] = useState(false);
  const [restoredEdgeIds, setRestoredEdgeIds] = useState(new Set());

  // Table-level and row-level dim state
  const [dimmedTables, setDimmedTables] = useState(new Set());
  const [dimmedRows, setDimmedRows] = useState(new Set());
  const [personActions, setPersonActions] = useState({});
  // Isolated row: when set to { tableName, rowIdx }, the edge filter keeps
  // edges terminating on that row at full opacity and dims everything else.
  // Set by clicking a merge badge (N↘) on a row label; cleared by clicking
  // the same badge again OR pressing Esc.
  const [isolatedRow, setIsolatedRow] = useState(null);
  const toggleIsolateIncoming = useCallback((tableName, rowIdx) => {
    setIsolatedRow((prev) =>
      prev && prev.tableName === tableName && prev.rowIdx === rowIdx
        ? null
        : { tableName, rowIdx }
    );
  }, []);
  // Visit filter: null = show all; set to a visit_occurrence_id to dim rows
  // in tables whose visit_occurrence_id column doesn't match.
  const [selectedVisitId, setSelectedVisitId] = useState(null);

  const toggleGlobalDim = useCallback(() => {
    setGlobalDimmed((prev) => {
      if (prev) setRestoredEdgeIds(new Set()); // reset overrides when restoring all
      return !prev;
    });
  }, []);

  const toggleSingleEdgeDim = useCallback((edgeId) => {
    if (globalDimmed) {
      // In global-dim mode, double-click restores/re-dims individual edges
      setRestoredEdgeIds((prev) => {
        const next = new Set(prev);
        if (next.has(edgeId)) next.delete(edgeId);
        else next.add(edgeId);
        return next;
      });
    }
    // When not in global-dim mode, individual toggling is handled locally by DimmableEdge
  }, [globalDimmed]);

  const toggleTableDim = useCallback((tableName) => {
    setDimmedTables((prev) => {
      const next = new Set(prev);
      if (next.has(tableName)) next.delete(tableName);
      else next.add(tableName);
      return next;
    });
  }, []);

  const toggleRowDim = useCallback((tableName, rowIdx) => {
    const key = `${tableName}-row-${rowIdx}`;
    setDimmedRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /**
   * Apply a personAction (or clear) to a set of patient ids at once.
   * Used by ParticipantToggle's "Show all" / "Hide all" buttons.
   * @param {Array<string>} ids
   * @param {'highlight'|'dim'|'remove'|null} action - null clears
   */
  const setBulkPersonActions = useCallback((ids, action) => {
    setPersonActions((prev) => {
      if (action === null) {
        // clear actions only for the supplied ids
        if (!ids || ids.length === 0) return {};
        const next = { ...prev };
        for (const pid of ids) delete next[pid];
        return next;
      }
      const next = { ...prev };
      for (const pid of ids) next[pid] = action;
      return next;
    });
  }, []);

  const setPersonAction = useCallback((personId, action) => {
    if (personId == null || String(personId).trim() === '') return;
    setPersonActions((prev) => {
      const next = { ...prev };
      if (action === null) {
        delete next[personId];  // clear
      } else if (action === 'highlight') {
        // Clear any existing highlight first (exclusive)
        for (const [pid, act] of Object.entries(next)) {
          if (act === 'highlight') delete next[pid];
        }
        next[personId] = 'highlight';
      } else {
        next[personId] = action;  // 'dim' or 'remove'
      }
      return next;
    });
  }, []);

  const handleRowDeleted = useCallback((tableName, deletedIdx) => {
    setDimmedRows((prev) => {
      const next = new Set();
      for (const key of prev) {
        const prefix = `${tableName}-row-`;
        if (key.startsWith(prefix)) {
          const idx = parseInt(key.slice(prefix.length), 10);
          if (idx === deletedIdx) continue; // remove deleted
          if (idx > deletedIdx) {
            next.add(`${tableName}-row-${idx - 1}`); // shift down
          } else {
            next.add(key);
          }
        } else {
          next.add(key);
        }
      }
      return next;
    });
  }, []);



  // Map { tableName: { rowIdx: personIdValue } } for person-dim lookups.
  // Uses store selector (like useEdgeResolution) so it only recomputes when row data changes, not on drags.
  const personIdByRow = useStore(personIdMapSelector, personIdMapEqual);

  // Per-table data-quality report. Recomputed when nodes change (which already
  // happens when rawTableData changes via replaceCanvasRows). We pass each
  // table's status through to its TableNode so the header dot can render.
  const validationReport = useMemo(
    () => validateData({ nodes }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes]
  );
  // Stable fingerprint for downstream memos that don't care about issue text.
  const validationFingerprint = reportStatusFingerprint(validationReport);
  const stemLengthByTable = useStore(stemLengthSelector, stemLengthEqual);
  const flippedByTable = useStore(flippedSelector, flippedEqual);

  /**
   * Visit list for the VisitToggle dropdown. One entry per visit_occurrence_id
   * found in VISIT_OCCURRENCE rows of currently-visible (non-removed) patients.
   * Each entry carries a per-table count of records that reference that visit
   * via a `visit_occurrence_id` column.
   *
   * Declared here, before the edge/node memos, so JS doesn't trip on the
   * temporal dead zone when the memos reference `visitDimmedRowKeys`.
   */
  const visits = useMemo(() => {
    const visitMap = {};
    const visitRows = rawTableData.VISIT_OCCURRENCE || [];
    for (const r of visitRows) {
      const v = r?.values?.visit_occurrence_id;
      if (v == null || String(v).trim() === '') continue;
      const id = String(v).trim();
      const pid = r?.values?.person_id != null ? String(r.values.person_id).trim() : null;
      if (pid && personActions[pid] === 'remove') continue;
      if (!visitMap[id]) {
        visitMap[id] = {
          id,
          label: id,
          personId: pid,
          conceptId: r.values.visit_concept_id,
          date: r.values.visit_start_date,
          countsByTable: {},
          total: 0,
        };
      }
    }
    for (const [tableName, rows] of Object.entries(rawTableData)) {
      if (tableName === 'VISIT_OCCURRENCE') continue;
      for (const r of rows || []) {
        const vid = r?.values?.visit_occurrence_id;
        if (vid == null || String(vid).trim() === '') continue;
        const id = String(vid).trim();
        if (!visitMap[id]) continue;
        visitMap[id].countsByTable[tableName] = (visitMap[id].countsByTable[tableName] || 0) + 1;
        visitMap[id].total += 1;
      }
    }
    return Object.values(visitMap);
  }, [rawTableData, personActions]);

  /**
   * Set of `${tableName}-row-${rowIdx}` keys to dim because the row's
   * visit_occurrence_id doesn't match the selected visit. Rows in tables
   * without a visit_occurrence_id column are never dimmed by this filter.
   */
  const visitDimmedRowKeys = useMemo(() => {
    if (!selectedVisitId) return new Set();
    const out = new Set();
    for (const node of nodes) {
      const schema = node.data?.schema;
      if (!schema) continue;
      const hasVisitCol = schema.columns?.some((c) => c.name === 'visit_occurrence_id');
      if (!hasVisitCol) continue;
      const rows = node.data?.rows || [];
      for (let i = 0; i < rows.length; i++) {
        const val = rows[i]?.values?.visit_occurrence_id;
        if (String(val ?? '').trim() !== String(selectedVisitId).trim()) {
          out.add(`${node.id}-row-${i}`);
        }
      }
    }
    return out;
  }, [selectedVisitId, nodes]);

  // Inject dim state into every edge's data
  const edgesWithDimState = useMemo(() => {
    const highlightedPersonId = Object.entries(personActions)
      .find(([, a]) => a === 'highlight')?.[0] ?? null;

    // Edges that should not render at all (e.g., both endpoints belong to
    // patients flagged 'remove'). Filtering here — instead of relying on the
    // DimmableEdge component to return null — avoids edge cases inside
    // React Flow's edge bookkeeping when hundreds of edges are removed
    // simultaneously, which was the root cause of the "Hide All ⇒ blank
    // page" crash.
    const out = [];
    for (const edge of resolvedEdges) {
      const tableDimmed = dimmedTables.has(edge.source) || dimmedTables.has(edge.target);
      const srcRowIdx = edge.data?.srcRowIdx;
      const tgtRowIdx = edge.data?.tgtRowIdx;
      const srcRowKey = srcRowIdx != null ? `${edge.source}-row-${srcRowIdx}` : null;
      const tgtRowKey = tgtRowIdx != null ? `${edge.target}-row-${tgtRowIdx}` : null;
      const rowDimmed =
        (srcRowKey && (dimmedRows.has(srcRowKey) || visitDimmedRowKeys.has(srcRowKey))) ||
        (tgtRowKey && (dimmedRows.has(tgtRowKey) || visitDimmedRowKeys.has(tgtRowKey)));

      let personEdgeAction = null;
      if (Object.keys(personActions).length > 0) {
        const srcPidValue = srcRowIdx != null ? personIdByRow[edge.source]?.[srcRowIdx] : null;
        const tgtPidValue = tgtRowIdx != null ? personIdByRow[edge.target]?.[tgtRowIdx] : null;
        const srcAction = resolvePersonAction(srcPidValue, personActions);
        const tgtAction = resolvePersonAction(tgtPidValue, personActions);

        if (srcAction === 'remove' || tgtAction === 'remove') {
          personEdgeAction = 'remove';
        } else if (srcAction === 'dim' || tgtAction === 'dim') {
          personEdgeAction = 'dim';
        } else if (highlightedPersonId) {
          const includes = (v) =>
            v === highlightedPersonId ||
            (Array.isArray(v) && v.indexOf(highlightedPersonId) !== -1);
          if (!includes(srcPidValue) && !includes(tgtPidValue)) {
            personEdgeAction = 'dim';
          }
        }
      }

      // Isolation: when an N↘ badge has been clicked, every edge NOT
      // terminating on that row gets dimmed. We override personEdgeAction
      // here (after the normal compute) so the existing dim cascade does
      // the visual work.
      if (isolatedRow) {
        const focused =
          edge.target === isolatedRow.tableName &&
          edge.data?.tgtRowIdx === isolatedRow.rowIdx;
        if (!focused && personEdgeAction !== 'remove') {
          personEdgeAction = 'dim';
        }
      }

      // If both endpoints are removed, skip this edge entirely so React
      // Flow never receives it.
      if (personEdgeAction === 'remove') continue;
      // Drop self-ref loops — represented now by the chain-ribbon chip on
      // each row instead of an external curve. Cleaner canvas, especially
      // for tables like VISIT_OCCURRENCE with many preceding-visit links.
      if (edge.data?.fkType === 'self_reference') continue;

      // Tracer state for this edge
      const edgeIsTracerEdge = tracerEdgeIds.has(edge.id);
      const edgeIsDrawnEdge = drawnEdgeIds.has(edge.id);
      const edgeIsInChain = chainEdgeIds.has(edge.id);

      // Only create new object if dim state actually changed
      const prevData = edge.data || {};
      if (
        prevData.globalDimmed === globalDimmed &&
        prevData.tableDimmed === tableDimmed &&
        prevData.rowDimmed === rowDimmed &&
        prevData.personEdgeAction === personEdgeAction &&
        prevData.restoredFromGlobal === (globalDimmed && restoredEdgeIds.has(edge.id)) &&
        prevData.onToggleDim === toggleSingleEdgeDim &&
        prevData.isTracerActive === isTracing &&
        prevData.isTracerEdge === edgeIsTracerEdge &&
        prevData.isDrawnEdge === edgeIsDrawnEdge &&
        prevData.isInChain === edgeIsInChain &&
        prevData.sourceStemLength === (stemLengthByTable[edge.source] || 40) &&
        prevData.targetStemLength === (stemLengthByTable[edge.target] || 40) &&
        prevData.sourceFlipped === (!!flippedByTable[edge.source]) &&
        prevData.targetFlipped === (!!flippedByTable[edge.target])
      ) {
        out.push(edge); // same reference — React Flow skips re-render
        continue;
      }

      out.push({
        ...edge,
        data: {
          ...edge.data,
          globalDimmed,
          restoredFromGlobal: globalDimmed && restoredEdgeIds.has(edge.id),
          onToggleDim: toggleSingleEdgeDim,
          tableDimmed,
          rowDimmed,
          personEdgeAction,
          isTracerActive: isTracing,
          isTracerEdge: edgeIsTracerEdge,
          isDrawnEdge: edgeIsDrawnEdge,
          isInChain: edgeIsInChain,
          sourceStemLength: stemLengthByTable[edge.source] || 40,
          targetStemLength: stemLengthByTable[edge.target] || 40,
          sourceFlipped: !!flippedByTable[edge.source],
          targetFlipped: !!flippedByTable[edge.target],
        },
      });
    }
    return out;
  }, [resolvedEdges, globalDimmed, restoredEdgeIds, toggleSingleEdgeDim, dimmedTables, dimmedRows, visitDimmedRowKeys, personActions, personIdByRow, isTracing, tracerEdgeIds, drawnEdgeIds, chainEdgeIds, stemLengthByTable, flippedByTable, isolatedRow]);

  /**
   * Bundle edges that share (source table, target table, target row, fk type,
   * source handle, target handle). When multiple edges collapse onto the same
   * geometry, render ONE thicker edge with a `×N` label instead of N stacked
   * lines that visually fight. Skips bundles of size 1 (no change).
   *
   * Bundling is intentionally aggressive on the source-handle dimension: when
   * several source rows in the same table FK to the same target row, we pick
   * the first such edge as the visual representative and stash the full list
   * of underlying edge ids on `bundleEdgeIds` so other features (tracer, edge
   * stats) can still iterate them.
   */
  const bundledEdges = useMemo(() => {
    const groups = new Map();
    const order = [];
    for (const e of edgesWithDimState) {
      const k = `${e.source}|${e.target}|${e.data?.tgtRowIdx ?? '-'}|${e.data?.fkType ?? 'std'}|${e.targetHandle ?? ''}`;
      if (!groups.has(k)) {
        groups.set(k, []);
        order.push(k);
      }
      groups.get(k).push(e);
    }
    const out = [];
    for (const k of order) {
      const grp = groups.get(k);
      if (grp.length === 1) { out.push(grp[0]); continue; }
      const rep = grp[0];
      const bundleId = `bundle-${rep.id}-x${grp.length}`;
      // Re-evaluate tracer state against the BUNDLE id, since the tracer
      // emits bundle ids (not underlying edge ids). Without this, bundled
      // edges never visually animate even though the tracer logs progress.
      const bundleIsTracerEdge = tracerEdgeIds.has(bundleId);
      const bundleIsDrawnEdge  = drawnEdgeIds.has(bundleId);
      const bundleIsInChain    = chainEdgeIds.has(bundleId);
      out.push({
        ...rep,
        id: bundleId,
        data: {
          ...rep.data,
          bundleCount: grp.length,
          bundleEdgeIds: grp.map((e) => e.id),
          isTracerEdge: bundleIsTracerEdge,
          isDrawnEdge:  bundleIsDrawnEdge,
          isInChain:    bundleIsInChain,
        },
      });
    }
    return out;
  }, [edgesWithDimState, tracerEdgeIds, drawnEdgeIds, chainEdgeIds]);

  // Ref kept in sync with `resolvedEdges` via a layout effect so the trace
  // starter always reads the latest edges without forcing nodes to re-render.
  // (Writing during render is a React-18 concurrent-mode hazard; doing the
  // assignment inside a useEffect runs after commit and is safe.)
  // Tracer walks bundledEdges directly (NOT resolvedEdges). bundledEdges have
  // the same id as the DOM-rendered <BaseEdge>, so tracerEdgeIds matches on
  // every hop. Previously we walked resolvedEdges and tried to alias underlying
  // ids to bundle ids — that worked logically but a stale ref or React-18
  // double-effect could leave the map empty, producing the same ghost gaps the
  // user reported. Walking bundled directly cuts that entire failure mode.
  const bundledEdgesRef = useRef(bundledEdges);
  useEffect(() => {
    bundledEdgesRef.current = bundledEdges;
  }, [bundledEdges]);

  const handleStartTrace = useCallback((tableName, rowIdx) => {
    startTrace(tableName, rowIdx, bundledEdgesRef.current);
  }, [startTrace]);

  // Escape key cancels active trace AND clears any active row isolation.
  useEffect(() => {
    if (!isTracing && !isolatedRow) return;
    const handler = (e) => {
      if (e.key !== 'Escape') return;
      if (isTracing) cancelTrace();
      if (isolatedRow) setIsolatedRow(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isTracing, cancelTrace, isolatedRow]);

  /**
   * Count incoming resolved edges per (target table, target row idx). Used by
   * TableNode to render an "←N" merge-density badge on rows that are the
   * target of multiple FK references — quickly surfaces hub rows.
   */
  const incomingEdgeCounts = useMemo(() => {
    const out = {};
    for (const edge of edgesWithDimState) {
      const tgt = edge.target;
      const tgtIdx = edge.data?.tgtRowIdx;
      if (!tgt || tgtIdx == null) continue;
      if (!out[tgt]) out[tgt] = {};
      out[tgt][tgtIdx] = (out[tgt][tgtIdx] || 0) + 1;
    }
    return out;
  }, [edgesWithDimState]);

  // Inject table/row/person dim state and callbacks into each node's data.
  // Pass only primitives/arrays (not Sets) so memo(TableNode) shallow comparison works.
  const nodesWithDimState = useMemo(() => {
    // Serialize personActions for memo stability
    const personActionsStr = Object.entries(personActions)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([pid, action]) => `${pid}:${action}`)
      .join(',');
    const highlightedPersonId = Object.entries(personActions)
      .find(([, a]) => a === 'highlight')?.[0] ?? null;

    return nodes.map((node) => {
      const isTableDimmed = dimmedTables.has(node.id);
      const isTracerDimmed = isTracing && !chainTables.has(node.id);
      const prefix = `${node.id}-row-`;
      // Combine user-clicked dimmed rows with visit-filter-dimmed rows. Both
      // funnel through TableNode's existing dimmedRowStr machinery.
      const combinedDimmed = new Set([
        ...[...dimmedRows].filter((k) => k.startsWith(prefix)),
        ...[...visitDimmedRowKeys].filter((k) => k.startsWith(prefix)),
      ]);
      const dimmedRowStr = [...combinedDimmed]
        .map((k) => k.slice(prefix.length))
        .sort()
        .join(',');

      // Array of { rowIdx, action } for person-level actions on this table.
      // Uses resolvePersonAction so multi-patient rows (FILE_ASSET) hide only
      // when EVERY owning patient is marked 'remove'.
      const personRowActions = [];
      if (Object.keys(personActions).length > 0) {
        const tablePersonMap = personIdByRow[node.id];
        if (tablePersonMap) {
          for (const [rowIdxStr, pidValue] of Object.entries(tablePersonMap)) {
            const action = resolvePersonAction(pidValue, personActions);
            if (action) personRowActions.push({ rowIdx: parseInt(rowIdxStr, 10), action });
          }
        }
      }

      const tableQuality = validationReport?.perTable?.[node.id];
      const isolatedRowIdxForThisTable =
        isolatedRow && isolatedRow.tableName === node.id ? isolatedRow.rowIdx : null;
      return {
        ...node,
        data: {
          ...node.data,
          tableQuality,         // { status, issues, counts } | undefined
          isolatedRowIdx: isolatedRowIdxForThisTable,
          onIsolateIncoming: toggleIsolateIncoming,
          isTableDimmed,
          isTracerDimmed,
          dimmedRowStr,
          personRowActions,       // Array<{ rowIdx, action }>
          personActionsStr,       // stable string for memo
          highlightedPersonId,    // string | null
          incomingCountsByRow: incomingEdgeCounts[node.id] || null,
          onSetPersonAction: setPersonAction,
          onToggleTableDim: toggleTableDim,
          onToggleRowDim: toggleRowDim,
          onRowDeleted: handleRowDeleted,
          onStartTrace: handleStartTrace,
        },
      };
    });
  }, [nodes, dimmedTables, dimmedRows, visitDimmedRowKeys, personActions, personIdByRow, setPersonAction, toggleTableDim, toggleRowDim, handleRowDeleted, handleStartTrace, isTracing, chainTables, incomingEdgeCounts, validationFingerprint, validationReport, isolatedRow, toggleIsolateIncoming]);

  // Per-set state cache: { [setId]: serializedNodes[] }
  const setStateCache = useRef({});

  // Cache rows for hidden tables so they can be restored
  const hiddenTableRows = useRef({});

  const visibleTableNames = useMemo(
    () => nodes.map((n) => n.id),
    [nodes]
  );

  /**
   * For each currently-hidden table, compute how many additional FK edges
   * would render between currently-visible tables and that hidden table if
   * the user enabled it. Counts respect the patient filter — rows attributed
   * to a fully-removed patient are not counted. Used by TableToggle to show
   * each hidden table with a "+N edges (breakdown)" hint.
   */
  const hiddenTableEdgeImpact = useMemo(() => {
    const out = {};
    const visibleSet = new Set(visibleTableNames);

    // Build a synthetic "full" state so the attribution walker knows about
    // hidden tables too. Rows for hidden tables live in rawTableData even
    // though they aren't in the canvas `nodes`.
    const fullNodes = Object.keys(rawTableData)
      .map((tn) => ({
        id: tn,
        data: { schema: getTableSchema(tn), rows: rawTableData[tn] || [] },
      }))
      .filter((n) => n.data.schema);
    const fullAttrib = buildPersonIdMap({ nodes: fullNodes });

    const isRowVisible = (tableName, rowIdx) => {
      if (Object.keys(personActions).length === 0) return true;
      const pidValue = fullAttrib[tableName]?.[rowIdx];
      if (pidValue == null) return true; // unattributed → treat as visible
      return resolvePersonAction(pidValue, personActions) !== 'remove';
    };

    // Index PK values per table (used both for outgoing FKs from hidden→visible
    // and incoming FKs from visible→hidden).
    const pkSetByTable = {};
    for (const node of fullNodes) {
      const pk = node.data.schema.primaryKey;
      if (!pk) continue;
      const set = new Set();
      for (const r of node.data.rows) {
        const v = String(r?.values?.[pk] ?? '').trim();
        if (v) set.add(v);
      }
      pkSetByTable[node.id] = set;
    }

    for (const node of fullNodes) {
      const tn = node.id;
      if (visibleSet.has(tn)) continue; // skip currently-visible tables
      const detail = {};
      let total = 0;

      // a) outgoing FKs from this hidden table to currently-visible tables
      for (const col of node.data.schema.columns) {
        if (!col.fk) continue;
        const tgtTable = col.fk.table;
        if (!visibleSet.has(tgtTable)) continue;
        if (tgtTable === tn) continue; // self-ref, separate from chain count
        const targetPkSet = pkSetByTable[tgtTable];
        if (!targetPkSet) continue;
        let n = 0;
        for (let i = 0; i < node.data.rows.length; i++) {
          if (!isRowVisible(tn, i)) continue;
          const v = String(node.data.rows[i]?.values?.[col.name] ?? '').trim();
          if (v && targetPkSet.has(v)) n += 1;
        }
        if (n > 0) {
          const key = `${tn}→${tgtTable}`;
          detail[key] = (detail[key] || 0) + n;
          total += n;
        }
      }

      // b) incoming FKs from currently-visible tables pointing AT this hidden table
      for (const other of fullNodes) {
        if (!visibleSet.has(other.id)) continue;
        for (const col of other.data.schema.columns) {
          if (!col.fk || col.fk.table !== tn) continue;
          const myPkSet = pkSetByTable[tn];
          if (!myPkSet) continue;
          let n = 0;
          for (let i = 0; i < other.data.rows.length; i++) {
            if (!isRowVisible(other.id, i)) continue;
            const v = String(other.data.rows[i]?.values?.[col.name] ?? '').trim();
            if (v && myPkSet.has(v)) n += 1;
          }
          if (n > 0) {
            const key = `${other.id}→${tn}`;
            detail[key] = (detail[key] || 0) + n;
            total += n;
          }
        }
      }

      if (total > 0) out[tn] = { total, detail };
    }
    return out;
  }, [visibleTableNames, rawTableData, personActions]);

  // Collect all distinct person_ids appearing in loaded data (PERSON table
  // primary keys plus any person_id FKs in other tables, as a safety net).
  // Sorted naturally to keep the toggle list stable.
  const allPersonIds = useMemo(() => {
    const set = new Set();
    const personRows = rawTableData.PERSON || [];
    for (const r of personRows) {
      const v = r?.values?.person_id;
      if (v != null && String(v).trim() !== '') set.add(String(v).trim());
    }
    // Fall back: if PERSON wasn't loaded but other tables reference person_id,
    // surface those too so they can still be hidden.
    if (set.size === 0) {
      for (const rows of Object.values(rawTableData)) {
        for (const r of rows || []) {
          const v = r?.values?.person_id;
          if (v != null && String(v).trim() !== '') set.add(String(v).trim());
        }
      }
    }
    return Array.from(set);
  }, [rawTableData]);

  // Restore a full multi-set session snapshot (from localStorage or imported file)
  const restoreSession = useCallback((snapshot) => {
    const { activeSetId, sets } = snapshot;
    if (!activeSetId || !sets) return;

    const setDef = getTableSet(activeSetId);
    if (!setDef) return;

    // Populate the cache with all stored sets
    for (const [setId, setData] of Object.entries(sets)) {
      if (setId !== activeSetId && setData.nodes) {
        setStateCache.current[setId] = setData.nodes;
      }
    }

    // Restore the active set
    setSelectedSetId(activeSetId);
    setCurrentSetDef(setDef);

    const activeData = sets[activeSetId];
    if (activeData?.nodes) {
      setNodes(rebuildNodes(activeData.nodes));
    }

    setTimeout(() => fitView({ padding: 0.1, maxZoom: 1 }), 50);
  }, [setNodes, fitView]);

  const { loadFromStorage, exportSession, importSession, clearSession } =
    useSessionPersistence(selectedSetId, nodes, restoreSession, setStateCache);

  // Track whether a saved session was found at startup. Used to decide
  // whether to auto-select the default set (done in a separate effect below,
  // after handleSetSelect is declared).
  const sessionRestoredRef = useRef(false);

  // Auto-restore from localStorage on mount.
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const snapshot = loadFromStorage();
    if (snapshot) {
      sessionRestoredRef.current = true;
      restoreSession(snapshot);
    }
  }, [loadFromStorage, restoreSession]);

  // Reusable: replace canvas node rows from a tableData payload.
  const replaceCanvasRows = useCallback((tableData) => {
    setNodes((prev) => {
      const nodeMap = {};
      for (const node of prev) nodeMap[node.id] = node;
      for (const node of prev) {
        const rows = tableData[node.id];
        if (rows) {
          const newRows = rows.map((r, idx) => ({
            rowId: `${node.id}-data-${idx}`,
            values: r.values,
          }));
          nodeMap[node.id] = { ...node, data: { ...node.data, rows: newRows } };
        } else {
          // Table has no incoming data — clear its rows for a clean swap.
          nodeMap[node.id] = { ...node, data: { ...node.data, rows: [] } };
        }
      }
      return prev.map((n) => nodeMap[n.id] || n);
    });
  }, [setNodes]);

  // Auto-push the loaded default dataset into the canvas exactly once. Skips
  // if the canvas already has rows (e.g., session restore brought them back).
  const autoCanvasSyncRef = useRef(false);
  useEffect(() => {
    if (autoCanvasSyncRef.current) return;
    if (!selectedSetId) return;
    if (Object.keys(rawTableData).length === 0) return;

    const hasExistingRows = nodes.some((n) => (n.data?.rows?.length || 0) > 0);
    if (hasExistingRows) {
      autoCanvasSyncRef.current = true;
      return;
    }
    replaceCanvasRows(rawTableData);
    autoCanvasSyncRef.current = true;
    setTimeout(() => fitView({ padding: 0.1, maxZoom: 1, duration: 300 }), 100);
  }, [rawTableData, selectedSetId, nodes, replaceCanvasRows, fitView]);

  // First-time default: the 27-patient view is overwhelming. Hide all but the
  // first patient on initial load, REGARDLESS of whether a session was
  // restored — the saved session restores canvas geometry but not the
  // personActions map, so we always start the working session focused on a
  // single sentinel case. The user can use Patients → Show all to expand.
  const initialHideDoneRef = useRef(false);
  useEffect(() => {
    if (initialHideDoneRef.current) return;
    const personRows = rawTableData.PERSON || [];
    if (personRows.length === 0) return;
    initialHideDoneRef.current = true;
    const personIds = Array.from(
      new Set(
        personRows
          .map((r) => r?.values?.person_id)
          .filter((v) => v != null && String(v).trim() !== '')
          .map((v) => String(v).trim())
      )
    ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    if (personIds.length > 1) {
      const toHide = personIds.slice(1);
      setPersonActions((prev) => {
        const next = { ...prev };
        for (const pid of toHide) next[pid] = 'remove';
        return next;
      });
    }
  }, [rawTableData]);

  /**
   * Handle a user-initiated custom-data load. REPLACES the current rawTableData
   * and the canvas rows (rather than appending), so the operation reads as
   * "switch datasets". Reloading the page restores the bundled default.
   */
  const handleCustomDataLoaded = useCallback((tableData, meta) => {
    cancelTrace();
    setRawTableData(tableData);
    // Custom uploads don't carry filename-derived labels; clear any leftover
    // mappings so the patient toggle shows raw person_ids until labels are
    // provided again.
    setPatientLabels({});
    replaceCanvasRows(tableData);
    const rowCount = Object.values(tableData).reduce((s, r) => s + r.length, 0);
    const tableCount = Object.keys(tableData).length;
    const source = meta?.source ? ` from "${meta.source}"` : '';
    setTimeout(
      () => addToast(`Loaded ${rowCount} row(s) across ${tableCount} table(s)${source}.`, 'success'),
      0
    );

    // Run validator against the newly-loaded data and surface any quality
    // issues. Doesn't block the load — purely informational.
    setTimeout(() => {
      // Re-derive a synthetic nodes-shape so we can validate before the canvas
      // memo settles (replaceCanvasRows is async via setState).
      const tempNodes = Object.keys(tableData).map((t) => ({
        id: t,
        data: { schema: getTableSchema(t), rows: tableData[t] || [] },
      })).filter((n) => n.data.schema);
      const report = validateData({ nodes: tempNodes });
      const { warn, error } = report.summary;
      if (error > 0) {
        addToast(
          `${error} table(s) have data-quality errors. Hover the red dots in table headers for details.`,
          'error'
        );
      } else if (warn > 0) {
        addToast(
          `${warn} table(s) have data-quality warnings. Hover the amber dots in table headers for details.`,
          'warning'
        );
      }
    }, 50);

    setTimeout(() => fitView({ padding: 0.1, maxZoom: 1, duration: 300 }), 100);
  }, [replaceCanvasRows, cancelTrace, addToast, fitView]);

  const handleSetSelect = useCallback((newSetId) => {
    cancelTrace();
    // Stash current set state before switching
    if (selectedSetId && nodes.length > 0) {
      setStateCache.current[selectedSetId] = serializeNodes(nodes);
    }

    if (!newSetId) {
      setSelectedSetId(null);
      setNodes([]);
      setCurrentSetDef(null);
      setGlobalDimmed(false);
      setRestoredEdgeIds(new Set());
      setDimmedTables(new Set());
      setDimmedRows(new Set());
      setPersonActions({});
      return;
    }

    const setDef = getTableSet(newSetId);
    if (!setDef) return;

    setSelectedSetId(newSetId);
    setCurrentSetDef(setDef);

    // Check cache for saved state
    const cached = setStateCache.current[newSetId];
    if (cached && cached.length > 0) {
      setNodes(rebuildNodes(cached));
    } else {
      // Fresh nodes from set definition
      const newNodes = setDef.tables
        .filter((t) => t.visible)
        .map((t) => {
          const schema = getTableSchema(t.tableName);
          return {
            id: t.tableName,
            type: 'tableNode',
            position: t.position,
            data: { schema, rows: [], stemLength: 40, flipped: false },
          };
        })
        .filter((n) => n.data.schema);

      setNodes(newNodes);
    }

    setTimeout(() => fitView({ padding: 0.1, maxZoom: 1 }), 50);
  }, [selectedSetId, nodes, setNodes, fitView, cancelTrace]);
  // Map setId -> case data filename for auto-load on switch
  const CASE_DATA_FILES = {
    // 2026-05-27 batch
    case_1_full_bridge: 'case_1_full_bridge.json',
    case_2_multiple_datasets: 'case_2_multiple_datasets.json',
    case_4_clinical_file: 'case_4_clinical_file.json',
    case_5_multiplexed_assay: 'case_5_multiplexed_assay.json',
    case_3_child_specimens: 'case_3_child_specimens.json',
    case_6_one_specimen_multiple_assays: 'case_6_one_specimen_multiple_assays.json',
    // earlier batch (sysbio_cdm_examples)
    case_clinical_file: 'data_clinical_file.json',
    case_derived_files: 'data_derived_files.json',
    case_overlapping_cohorts: 'data_overlapping_cohorts.json',
    case_full_bridge: 'data_full_bridge.json',
    case_multiplexed_assay: 'data_multiplexed_assay.json',
    case_one_specimen_multiple_assays: 'data_one_specimen_multiple_assays.json',
  };

  const handleSetSelectAndLoad = useCallback(async (newSetId) => {
    handleSetSelect(newSetId);
    if (!newSetId) { setRawTableData({}); return; }
    const fname = CASE_DATA_FILES[newSetId];
    if (!fname) {
      // No bundled data for this set; clear so the canvas is empty
      setRawTableData({});
      return;
    }
    try {
      const res = await fetch(`/data/cases/${fname}`);
      if (!res.ok) return;
      const payload = await res.json();
      if (!Array.isArray(payload?.rows)) return;
      const tableData = {};
      const labels = {};
      for (const row of payload.rows) {
        if (!row?.table || !row?.values) continue;
        const t = String(row.table).trim();
        if (!tableData[t]) tableData[t] = [];
        tableData[t].push({ values: row.values });
        const pid = row.values.person_id;
        if (pid != null && String(pid).trim() !== '') {
          labels[String(pid).trim()] = newSetId;
        }
      }
      setRawTableData(tableData);
      if (Object.keys(labels).length > 0) {
        setPatientLabels((prev) => ({ ...prev, ...labels }));
      }
      // Bypass auto-canvas-sync effect (it races with the new-set node creation).
      // Wait for handleSetSelect's setNodes to settle, then push rows directly.
      autoCanvasSyncRef.current = true; // suppress the effect
      setTimeout(() => {
        replaceCanvasRows(tableData);
        setTimeout(() => fitView({ padding: 0.1, maxZoom: 1, duration: 300 }), 100);
      }, 50);
    } catch (e) {
      // Network/parse failure — leave the canvas empty for this set
      // eslint-disable-next-line no-console
      console.warn('Failed to load case data:', e);
    }
  }, [handleSetSelect, replaceCanvasRows, fitView]);


  // After the restore attempt above settles, if no saved session existed and
  // no set has been selected, auto-select the one available set so the canvas
  // isn't empty by default. Placed after handleSetSelect's declaration to
  // avoid Temporal Dead Zone errors.
  const autoSelectDoneRef = useRef(false);
  useEffect(() => {
    if (autoSelectDoneRef.current) return;
    if (!restoredRef.current) return; // wait for restore attempt
    if (selectedSetId) {
      autoSelectDoneRef.current = true;
      return;
    }
    if (sessionRestoredRef.current) {
      // Restore is in-flight; let it finish.
      return;
    }
    autoSelectDoneRef.current = true;
    handleSetSelect('case_clinical_file');
  }, [selectedSetId, handleSetSelect]);

  const handleToggleTable = useCallback((tableName, show) => {
    if (!currentSetDef) return;

    if (show) {
      const tableDef = currentSetDef.tables.find((t) => t.tableName === tableName);
      if (!tableDef) return;
      const schema = getTableSchema(tableName);
      if (!schema) return;

      // Restore cached rows if available
      const cachedRows = hiddenTableRows.current[tableName] || [];
      delete hiddenTableRows.current[tableName];

      setNodes((prev) => [
        ...prev,
        {
          id: tableName,
          type: 'tableNode',
          position: tableDef.position,
          data: { schema, rows: cachedRows, stemLength: 40, flipped: false },
        },
      ]);
    } else {
      // Stash rows before removing
      setNodes((prev) => {
        const node = prev.find((n) => n.id === tableName);
        if (node?.data?.rows?.length > 0) {
          hiddenTableRows.current[tableName] = node.data.rows;
        }
        return prev.filter((n) => n.id !== tableName);
      });
    }
  }, [currentSetDef, setNodes]);


  const isErdTab = activeTab === 'erd';

  return (
    <div className="h-screen flex flex-col">
      <ToastContainer />
      {/*
        Header. The app title + Upload affordances are always shown. The
        ERD-specific controls (set selector, table toggle, fit view, export,
        import, clear) only show when the ERD tab is active so they don't
        distract on dashboard tabs.
      */}
      <header className="h-16 bg-gray-800 flex items-center px-5 gap-5 shrink-0 relative z-50">
        <h1 className="text-white text-lg font-bold">SysBio CDM Explorer</h1>
        {isErdTab && (
          <SetSelector selectedSetId={selectedSetId} onSelect={handleSetSelectAndLoad} />
        )}
        {isErdTab && currentSetDef && (
          <>
            <TableToggle
              allTables={currentSetDef.tables}
              visibleTableNames={visibleTableNames}
              hiddenTableEdgeImpact={hiddenTableEdgeImpact}
              onToggle={handleToggleTable}
              onLocate={(tableName) => fitView({ nodes: [{ id: tableName }], padding: 0.3, maxZoom: 1.2, duration: 300 })}
            />
            <ParticipantToggle
              personIds={allPersonIds}
              personLabels={patientLabels}
              personActions={personActions}
              onSetAction={setPersonAction}
              onSetAll={(action) => setBulkPersonActions(allPersonIds, action)}
            />
            <VisitToggle
              visits={visits}
              selectedVisitId={selectedVisitId}
              onSelect={setSelectedVisitId}
            />
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          {defaultLoad.status === 'loading' && (
            <span className="text-xs text-gray-300">
              Loading data… {defaultLoad.progress.loaded}/{defaultLoad.progress.total}
            </span>
          )}
          {defaultLoad.status === 'ready' && (
            <span className="text-xs text-green-300" title={defaultLoad.datasetName || 'Default dataset'}>
              ● Data loaded
            </span>
          )}
          {defaultLoad.status === 'error' && (
            <span className="text-xs text-red-300" title={defaultLoad.error || 'error'}>
              ● Data load error
            </span>
          )}
          <DataUpload onDataLoaded={handleCustomDataLoaded} />
          {isErdTab && (
            <>
              <ErdHelpButton />
              <button
                className="text-gray-400 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400"
                onClick={() => fitView({ padding: 0.1, maxZoom: 1, duration: 300 })}
                title="Fit all tables to viewport"
              >
                Fit View
              </button>
              <button
                className="text-gray-400 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400"
                onClick={exportSession}
                title="Save current canvas layout (positions, visible tables) to a JSON file"
              >
                Save Layout
              </button>
              <button
                className="text-gray-400 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400"
                onClick={importSession}
                title="Restore a previously-saved canvas layout from a JSON file"
              >
                Restore Layout
              </button>
              <button
                className="text-gray-400 hover:text-red-400 text-xs border border-gray-600 rounded px-2 py-1 hover:border-red-400"
                onClick={() => { if (window.confirm('Reset canvas layout to default? Your typed values stay in the bundled dataset and will reload.')) { clearSession(); location.reload(); } }}
                title="Reset canvas to the default case_clinical_file layout"
              >
                Reset Layout
              </button>
            </>
          )}
        </div>
      </header>

      <Tabs tabs={TABS} activeTab={activeTab} onChange={setActiveTab} />

      {/*
        Tab content. All panes stay mounted with CSS visibility switching so
        heavyweight content (the ERD canvas, future Coverage/Linkage state)
        doesn't lose its state on tab navigation. `flex-1 relative` gives the
        absolutely-positioned panes a sized container to fill.
      */}
      <div className="flex-1 relative bg-gray-50">
        <div className={isErdTab ? 'absolute inset-0' : 'hidden'}>
          <ReactFlow
            nodes={nodesWithDimState}
            edges={bundledEdges}
            onNodesChange={onNodesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.1, maxZoom: 1 }}
            nodesConnectable={false}
            elevateNodesOnSelect={false}
            elevateEdgesOnSelect={false}
            style={{ '--xy-edge-stroke-default': '#6b7280' }}
            minZoom={0.02}
          >
            <Background />
            <Controls />
            <MiniMap
              nodeStrokeWidth={3}
              zoomable
              pannable
              nodeColor={(node) => getTableColor(node.id)}
            />
            <EdgeStats edges={bundledEdges} />
            <EdgeLegend globalDimmed={globalDimmed} onToggleGlobalDim={toggleGlobalDim} />
          </ReactFlow>
        </div>
        {/* ⚠ DISABLED: Coverage tab — see TABS comment above for reason
        <div className={activeTab === 'coverage' ? 'absolute inset-0 overflow-auto' : 'hidden'}>
          <CoverageTab rawTableData={rawTableData} patientLabels={patientLabels} />
        </div>
        */}
        {/* ⚠ DISABLED: Linkage tab — see TABS comment above for reason
        <div className={activeTab === 'linkage' ? 'absolute inset-0 overflow-auto' : 'hidden'}>
          <LinkageTab rawTableData={rawTableData} patientLabels={patientLabels} />
        </div>
        */}
        <div className={activeTab === 'query' ? 'absolute inset-0 overflow-auto' : 'hidden'}>
          <QueryTab rawTableData={rawTableData} patientLabels={patientLabels} />
        </div>
        <div className={activeTab === 'dictionary' ? 'absolute inset-0 overflow-auto' : 'hidden'}>
          <DictionaryTab dictionary={dictionary} rawTableData={rawTableData} />
        </div>
        {/* ⚠ DISABLED: About tab — see TABS comment above for reason
        <div className={activeTab === 'about' ? 'absolute inset-0 overflow-auto' : 'hidden'}>
          <AboutPlaceholder rawTableData={rawTableData} />
        </div>
        */}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <TableColorProvider>
      <ReactFlowProvider>
        <Flow />
      </ReactFlowProvider>
    </TableColorProvider>
  );
}
