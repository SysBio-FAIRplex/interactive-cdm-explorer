import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { HOP_DURATION, HOLD_DURATION } from '../utils/tracerStyle';

/**
 * Build a sequential trace from a clicked row outward.
 *
 * Walks only RESOLVED edges (whatever is in `edges`). At each visited row,
 * outgoing edges (where this row is the source — the row's own FK columns
 * pointing to parent tables) are emitted first, then incoming edges (where
 * other rows reference this row). The result is a flat array of edge IDs
 * in animation order, so the UI can animate one connection at a time
 * snaking out from origin → parents → children → grandchildren …
 *
 * @param {string} startTable
 * @param {number} startRowIdx
 * @param {Array<{id: string, source: string, target: string, data: any}>} edges
 * @returns {string[]} ordered list of edge IDs
 */
export function buildChainSequence(startTable, startRowIdx, edges) {
  const visited = new Set([`${startTable}-${startRowIdx}`]);
  const usedEdges = new Set();
  const sequence = [];
  const queue = [{ table: startTable, rowIdx: startRowIdx }];

  while (queue.length > 0) {
    const { table, rowIdx } = queue.shift();
    const outgoing = [];
    const incoming = [];

    for (const edge of edges) {
      if (usedEdges.has(edge.id)) continue;
      const srcIdx = edge.data?.srcRowIdx;
      const tgtIdx = edge.data?.tgtRowIdx;
      const isSrc = edge.source === table && srcIdx === rowIdx;
      const isTgt = edge.target === table && tgtIdx === rowIdx;
      if (!isSrc && !isTgt) continue;
      if (isSrc) outgoing.push({ edge, isOut: true });
      else incoming.push({ edge, isOut: false });
    }

    // FACT_RELATIONSHIP rows hold a pair (fact_id_1, fact_id_2). When we
    // visit one, emit BOTH outgoing edges as a single hop group so the user
    // sees the simultaneous resolution to the two referenced records.
    if (table === 'FACT_RELATIONSHIP' && outgoing.length >= 2) {
      const group = [];
      for (const { edge } of outgoing) {
        if (usedEdges.has(edge.id)) continue;
        usedEdges.add(edge.id);
        group.push(edge.id);
        const tgtIdx = edge.data?.tgtRowIdx;
        const key = `${edge.target}-${tgtIdx}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ table: edge.target, rowIdx: tgtIdx });
        }
      }
      if (group.length > 0) sequence.push(group);
      // Fall through to handle incoming edges normally (one per hop).
      for (const { edge } of incoming) {
        if (usedEdges.has(edge.id)) continue;
        usedEdges.add(edge.id);
        sequence.push(edge.id);
        const srcIdx = edge.data?.srcRowIdx;
        const key = `${edge.source}-${srcIdx}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ table: edge.source, rowIdx: srcIdx });
        }
      }
      continue;
    }

    // Standard case: parents (out) first, then children (in), one per hop.
    for (const { edge, isOut } of [...outgoing, ...incoming]) {
      if (usedEdges.has(edge.id)) continue;
      usedEdges.add(edge.id);
      sequence.push(edge.id);

      const srcIdx = edge.data?.srcRowIdx;
      const tgtIdx = edge.data?.tgtRowIdx;

      if (isOut) {
        const key = `${edge.target}-${tgtIdx}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ table: edge.target, rowIdx: tgtIdx });
        }
      } else {
        const key = `${edge.source}-${srcIdx}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ table: edge.source, rowIdx: srcIdx });
        }
      }
    }
  }
  return sequence;
}

/**
 * Set of table names involved in a sequence — for tracer-dim of unrelated tables.
 */
export function extractChainTables(sequence, edges) {
  const idSet = new Set();
  for (const entry of sequence) {
    if (Array.isArray(entry)) entry.forEach((id) => idSet.add(id));
    else idSet.add(entry);
  }
  const tables = new Set();
  for (const edge of edges) {
    if (idSet.has(edge.id)) {
      tables.add(edge.source);
      tables.add(edge.target);
    }
  }
  return tables;
}

export function useConnectionTracer() {
  const [sequence, setSequence] = useState([]);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [tracerEdgeIds, setTracerEdgeIds] = useState(new Set());
  const [drawnEdgeIds, setDrawnEdgeIds] = useState(new Set());
  const [chainTables, setChainTables] = useState(new Set());
  const tracingRef = useRef(null);

  const isTracing = sequence.length > 0;
  const chainEdgeIds = useMemo(() => {
    const set = new Set();
    for (const entry of sequence) {
      if (Array.isArray(entry)) entry.forEach((id) => set.add(id));
      else set.add(entry);
    }
    return set;
  }, [sequence]);

  const cancelTrace = useCallback(() => {
    setSequence([]);
    setActiveIdx(-1);
    setTracerEdgeIds(new Set());
    setDrawnEdgeIds(new Set());
    setChainTables(new Set());
    tracingRef.current = null;
  }, []);

  const startTrace = useCallback((tableName, rowIdx, edges) => {
    // Same origin clicked again → toggle off.
    const current = tracingRef.current;
    if (current && current.table === tableName && current.rowIdx === rowIdx) {
      cancelTrace();
      return;
    }

    const seq = buildChainSequence(tableName, rowIdx, edges);
    if (seq.length === 0) {
      cancelTrace();
      return;
    }
    // Cap so a pathological BFS can't run for minutes.
    const cappedSeq = seq.slice(0, 20);

    tracingRef.current = { table: tableName, rowIdx };
    setSequence(cappedSeq);
    setDrawnEdgeIds(new Set());
    setChainTables(extractChainTables(seq, edges));
    setActiveIdx(0);
  }, [cancelTrace]);

  // Snake one edge at a time through the sequence.
  useEffect(() => {
    if (activeIdx < 0 || sequence.length === 0) {
      setTracerEdgeIds(new Set());
      return;
    }
    if (activeIdx < sequence.length) {
      const currentEntry = sequence[activeIdx];
      const currentIds = Array.isArray(currentEntry) ? currentEntry : [currentEntry];
      setTracerEdgeIds(new Set(currentIds));
      const timer = setTimeout(() => {
        setDrawnEdgeIds((prev) => {
          const next = new Set(prev);
          currentIds.forEach((id) => next.add(id));
          return next;
        });
        setActiveIdx((prev) => prev + 1);
      }, HOP_DURATION);
      return () => clearTimeout(timer);
    }
    // Sequence finished — hold the full chain visible briefly, then auto-cancel.
    setTracerEdgeIds(new Set());
    const holdTimer = setTimeout(() => cancelTrace(), HOLD_DURATION);
    return () => clearTimeout(holdTimer);
  }, [activeIdx, sequence, cancelTrace]);

  return { tracerEdgeIds, drawnEdgeIds, chainEdgeIds, chainTables, isTracing, startTrace, cancelTrace };
}
