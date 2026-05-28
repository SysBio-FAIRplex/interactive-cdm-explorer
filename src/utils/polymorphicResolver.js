import polymorphicMap from '../../schemas/polymorphic_fk_map.json';

export function resolveFieldConceptId(fieldConceptId) {
  if (!fieldConceptId) return null;
  return polymorphicMap.fieldConceptIdMap[String(fieldConceptId)] || null;
}

export function resolveDomainConceptId(domainConceptId) {
  if (!domainConceptId) return null;
  return polymorphicMap.domainConceptIdMap[String(domainConceptId)] || null;
}

export function getFieldConceptLabel(fieldConceptId) {
  const resolution = resolveFieldConceptId(fieldConceptId);
  if (!resolution) return null;
  return `${resolution.table.toLowerCase()}.${resolution.column}`;
}

export function getAllFieldConceptEntries() {
  return Object.entries(polymorphicMap.fieldConceptIdMap).map(([id, target]) => ({
    id,
    label: `${target.table.toLowerCase()}.${target.column}`,
    table: target.table,
    column: target.column,
  }));
}

export function getAllDomainConceptEntries() {
  return Object.entries(polymorphicMap.domainConceptIdMap).map(([id, target]) => ({
    id,
    label: target.table,
    table: target.table,
    column: target.column,
  }));
}
