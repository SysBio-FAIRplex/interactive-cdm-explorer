import { createContext, useContext, useState, useCallback, useMemo } from 'react';

const TABLE_COLOR_MAP = {
  PERSON:                '#2563eb',
  OBSERVATION_PERIOD:    '#0891b2',
  VISIT_OCCURRENCE:      '#0d9488',
  VISIT_DETAIL:          '#059669',
  CONDITION_OCCURRENCE:  '#16a34a',
  PROCEDURE_OCCURRENCE:  '#65a30d',
  MEASUREMENT:           '#ca8a04',
  OBSERVATION:           '#ea580c',
  DEATH:                 '#dc2626',
  NOTE:                  '#e11d48',
  SPECIMEN:              '#9333ea',
  FACT_RELATIONSHIP:     '#7c3aed',
  CARE_SITE:             '#4f46e5',
  LOCATION:              '#0284c7',
  CONDITION_ERA:         '#0f766e',
  EPISODE:               '#b45309',
  EPISODE_EVENT:         '#c2410c',
  METADATA:              '#6d28d9',
  CDM_SOURCE:            '#475569',
  COHORT:                '#be123c',
  COHORT_DEFINITION:     '#86198f',
  ASSAY:                 '#1d4ed8',
};

export const POLYMORPHIC_COLOR = '#d946ef';

const STORAGE_KEY = 'omop-erd-table-colors';

function loadOverrides() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
}

function saveOverrides(overrides) {
  try {
    if (Object.keys(overrides).length === 0) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
    }
  } catch {
    // localStorage unavailable
  }
}

// Static fallback for non-component code (e.g., MiniMap nodeColor callback)
export function getTableColor(tableName) {
  const overrides = loadOverrides();
  return overrides[tableName] || TABLE_COLOR_MAP[tableName] || '#6b7280';
}

export function getTableColorLight(tableName) {
  const hex = getTableColor(tableName);
  return hex + '18';
}

// --- React Context ---

const TableColorContext = createContext(null);

export function TableColorProvider({ children }) {
  const [overrides, setOverrides] = useState(loadOverrides);

  const getColor = useCallback((tableName) => {
    return overrides[tableName] || TABLE_COLOR_MAP[tableName] || '#6b7280';
  }, [overrides]);

  const getColorLight = useCallback((tableName) => {
    return getColor(tableName) + '18';
  }, [getColor]);

  const setColor = useCallback((tableName, hexColor) => {
    setOverrides((prev) => {
      const next = { ...prev, [tableName]: hexColor };
      saveOverrides(next);
      return next;
    });
  }, []);

  const resetColor = useCallback((tableName) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[tableName];
      saveOverrides(next);
      return next;
    });
  }, []);

  const resetAll = useCallback(() => {
    setOverrides({});
    saveOverrides({});
  }, []);

  const value = useMemo(() => ({
    getColor,
    getColorLight,
    setColor,
    resetColor,
    resetAll,
  }), [getColor, getColorLight, setColor, resetColor, resetAll]);

  return (
    <TableColorContext.Provider value={value}>
      {children}
    </TableColorContext.Provider>
  );
}

export function useTableColors() {
  const ctx = useContext(TableColorContext);
  if (!ctx) {
    throw new Error('useTableColors must be used within a TableColorProvider');
  }
  return ctx;
}

export default TABLE_COLOR_MAP;
