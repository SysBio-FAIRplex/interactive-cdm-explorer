import { useMemo } from 'react';
import { useStore } from '@xyflow/react';
import { resolveFieldConceptId, resolveDomainConceptId } from '../utils/polymorphicResolver';
import { useTableColors, POLYMORPHIC_COLOR } from '../utils/tableColors';

// Custom selector: extract only the data we need for edge computation.
// This avoids recomputing edges when nodes are merely dragged (position changes).
function rowDataSelector(state) {
  return state.nodes.map((n) => ({
    id: n.id,
    tableName: n.data.schema.tableName,
    schema: n.data.schema,
    rows: n.data.rows,
  }));
}

// Shallow comparison for the selector output
function shallowArrayEqual(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].rows !== b[i].rows) return false;
  }
  return true;
}

function toStr(v) {
  if (v == null) return '';
  return String(v).trim();
}

function buildPKIndex(nodeData) {
  const index = {};
  for (const node of nodeData) {
    const { tableName, schema, rows } = node;
    if (!schema.primaryKey || !rows || rows.length === 0) continue;
    const pkCol = schema.primaryKey;
    const colIndex = {};
    for (let i = 0; i < rows.length; i++) {
      const val = toStr(rows[i].values[pkCol]);
      if (val !== '') {
        colIndex[val] = i;
      }
    }
    index[tableName] = { [pkCol]: colIndex };
  }
  return index;
}

function resolveStandardFKEdges(edges, nodeData, pkIndex, getColor) {
  const selfRefCounters = {};
  for (const node of nodeData) {
    const { tableName, schema, rows } = node;
    if (!rows || rows.length === 0) continue;

    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];

      for (const col of schema.columns) {
        if (!col.fk) continue;

        const value = toStr(row.values[col.name]);
        if (value === '') continue;

        const { table: targetTable, column: targetColumn } = col.fk;
        const targetRowIdx = pkIndex[targetTable]?.[targetColumn]?.[value];

        if (targetRowIdx !== undefined) {
          const isSelfRef = tableName === targetTable;

          let selfRefIndex;
          if (isSelfRef) {
            if (!selfRefCounters[tableName]) selfRefCounters[tableName] = 0;
            selfRefIndex = selfRefCounters[tableName]++;
          }

          edges.push({
            id: `${isSelfRef ? 'self' : 'std'}-${tableName}-${col.name}-r${rowIdx}-${targetTable}-r${targetRowIdx}`,
            source: tableName,
            sourceHandle: `${tableName}-source-row-${rowIdx}`,
            target: targetTable,
            targetHandle: `${targetTable}-target-row-${targetRowIdx}`,
            type: isSelfRef ? 'selfRef' : 'dimmable',
            data: {
              fkType: isSelfRef ? 'self_reference' : 'standard',
              sourceColumn: col.name,
              targetColumn: targetColumn,
              srcRowIdx: rowIdx,
              tgtRowIdx: targetRowIdx,
              ...(isSelfRef && { selfRefIndex }),
            },
            style: { stroke: getColor(tableName), strokeWidth: 2.5 },
            zIndex: 0,
          });
        }
      }
    }
  }
}

function resolvePolymorphicFKEdges(edges, nodeData, pkIndex, getColor) {
  for (const node of nodeData) {
    const { tableName, schema, rows } = node;
    if (!rows || rows.length === 0) continue;

    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];

      for (const col of schema.columns) {
        if (!col.polymorphicFK || col.polymorphicFK.role !== 'event_id') continue;

        const eventIdValue = toStr(row.values[col.name]);
        if (eventIdValue === '') continue;

        // Get the resolver column value
        const resolverColName = col.polymorphicFK.resolverColumn;
        const resolverValue = toStr(row.values[resolverColName]);
        if (resolverValue === '') continue;

        // Resolve the field_concept_id to target table.column
        const resolution = resolveFieldConceptId(resolverValue);
        if (!resolution) continue;

        // Find matching row in target table
        const targetRowIdx = pkIndex[resolution.table]?.[resolution.column]?.[eventIdValue];
        if (targetRowIdx === undefined) continue;

        edges.push({
          id: `poly-${tableName}-${col.name}-r${rowIdx}-${resolution.table}-r${targetRowIdx}`,
          source: tableName,
          sourceHandle: `${tableName}-source-row-${rowIdx}`,
          target: resolution.table,
          targetHandle: `${resolution.table}-target-row-${targetRowIdx}`,
          type: 'dimmable',
          data: {
            fkType: 'polymorphic',
            sourceColumn: col.name,
            resolverColumn: resolverColName,
            resolverValue: resolverValue,
            targetTable: resolution.table,
            targetColumn: resolution.column,
            label: `${resolution.table.toLowerCase()}.${resolution.column}`,
            gradientSource: getColor(tableName),
            gradientTarget: getColor(resolution.table),
            srcRowIdx: rowIdx,
            tgtRowIdx: targetRowIdx,
          },
          style: { strokeWidth: 4, strokeDasharray: '8 4' },
          zIndex: 0,
        });
      }
    }
  }
}

function resolveFactRelationshipEdges(edges, nodeData, pkIndex, getColor) {
  for (const node of nodeData) {
    const { tableName, schema, rows } = node;
    if (tableName !== 'FACT_RELATIONSHIP' || !rows || rows.length === 0) continue;

    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];

      // Resolve both sides
      for (const side of ['1', '2']) {
        const domainValue = toStr(row.values[`domain_concept_id_${side}`]);
        const factIdValue = toStr(row.values[`fact_id_${side}`]);
        if (domainValue === '' || factIdValue === '') continue;

        const resolution = resolveDomainConceptId(domainValue);
        if (!resolution) continue;

        const targetRowIdx = pkIndex[resolution.table]?.[resolution.column]?.[factIdValue];
        if (targetRowIdx === undefined) continue;

        edges.push({
          id: `fact-s${side}-r${rowIdx}-${resolution.table}-r${targetRowIdx}`,
          source: 'FACT_RELATIONSHIP',
          sourceHandle: `FACT_RELATIONSHIP-source-row-${rowIdx}`,
          target: resolution.table,
          targetHandle: `${resolution.table}-target-row-${targetRowIdx}`,
          type: 'dimmable',
          data: {
            fkType: 'fact_relationship',
            side: side,
            domainConceptId: domainValue,
            factId: factIdValue,
            targetTable: resolution.table,
            targetColumn: resolution.column,
            gradientSource: getColor('FACT_RELATIONSHIP'),
            gradientTarget: getColor(resolution.table),
            srcRowIdx: rowIdx,
            tgtRowIdx: targetRowIdx,
          },
          style: { strokeWidth: 2.5, strokeDasharray: '4 4' },
          zIndex: 0,
        });
      }
    }
  }
}

export function useEdgeResolution() {
  const nodeData = useStore(rowDataSelector, shallowArrayEqual);
  const { getColor } = useTableColors();

  const edges = useMemo(() => {
    if (!nodeData || nodeData.length === 0) return [];

    const pkIndex = buildPKIndex(nodeData);
    const allEdges = [];

    resolveStandardFKEdges(allEdges, nodeData, pkIndex, getColor);
    resolvePolymorphicFKEdges(allEdges, nodeData, pkIndex, getColor);
    resolveFactRelationshipEdges(allEdges, nodeData, pkIndex, getColor);

    return allEdges;
  }, [nodeData, getColor]);

  return edges;
}
