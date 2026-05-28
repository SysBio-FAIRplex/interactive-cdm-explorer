const tableModules = import.meta.glob('/schemas/tables/*.json', { eager: true });
const setModules = import.meta.glob('/schemas/sets/*.json', { eager: true });

const tableDefs = {};
for (const [path, mod] of Object.entries(tableModules)) {
  const schema = mod.default;
  tableDefs[schema.tableName] = schema;
}

const setDefs = {};
for (const [path, mod] of Object.entries(setModules)) {
  const set = mod.default;
  setDefs[set.setId] = set;
}

export function getTableSchema(tableName) {
  return tableDefs[tableName] || null;
}

export function getTableSet(setId) {
  return setDefs[setId] || null;
}

export function getAllSetIds() {
  return Object.values(setDefs).map((s) => ({
    setId: s.setId,
    displayName: s.displayName,
  }));
}

export { tableDefs, setDefs };
