import { useCallback, useEffect, useRef } from 'react';

const STORAGE_KEY = 'sysbio-cdm-cases-session-v1';
const DEBOUNCE_MS = 500;

/**
 * Serializes node state for saving.
 * Strips the schema object (can be re-hydrated from schemaLoader) to keep payload small.
 * Preserves: id, position, row data.
 */
function serializeNodes(nodes) {
  return nodes.map((n) => ({
    id: n.id,
    position: n.position,
    rows: n.data?.rows || [],
  }));
}

/**
 * Builds a multi-set snapshot containing all cached sets plus the active one.
 */
function buildSnapshot(activeSetId, currentNodes, cacheRef) {
  const sets = {};

  // Include all cached sets
  if (cacheRef?.current) {
    for (const [setId, cachedNodes] of Object.entries(cacheRef.current)) {
      sets[setId] = { nodes: cachedNodes };
    }
  }

  // Overwrite/add the active set with live node state
  if (activeSetId && currentNodes.length > 0) {
    sets[activeSetId] = { nodes: serializeNodes(currentNodes) };
  }

  return {
    version: 2,
    savedAt: new Date().toISOString(),
    activeSetId,
    sets,
  };
}

/**
 * Migrates a v1 snapshot (single-set) to v2 format (multi-set).
 */
function migrateV1(snapshot) {
  if (!snapshot.selectedSetId || !snapshot.nodes) return null;
  return {
    version: 2,
    savedAt: snapshot.savedAt || new Date().toISOString(),
    activeSetId: snapshot.selectedSetId,
    sets: {
      [snapshot.selectedSetId]: { nodes: snapshot.nodes },
    },
  };
}

/**
 * Hook providing auto-save to localStorage and manual export/import.
 * Supports multi-set persistence: all table sets retain their state.
 *
 * @param {string|null} selectedSetId
 * @param {Array} nodes - React Flow nodes
 * @param {Function} restoreSession - callback(snapshot) to restore state
 * @param {React.RefObject} cacheRef - ref holding { [setId]: serializedNodes[] }
 */
export function useSessionPersistence(selectedSetId, nodes, restoreSession, cacheRef) {
  const timerRef = useRef(null);

  // Auto-save to localStorage (debounced)
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      try {
        const snapshot = buildSnapshot(selectedSetId, nodes, cacheRef);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      } catch {
        // localStorage full or unavailable
      }
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [selectedSetId, nodes, cacheRef]);

  // Load from localStorage on mount
  const loadFromStorage = useCallback(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) return null;
      const parsed = JSON.parse(stored);

      // Migrate v1 → v2 if needed
      if (!parsed.version || parsed.version < 2) {
        return migrateV1(parsed);
      }
      return parsed;
    } catch {
      return null;
    }
  }, []);

  // Export session as JSON file download (all sets)
  const exportSession = useCallback(() => {
    const snapshot = buildSnapshot(selectedSetId, nodes, cacheRef);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    a.href = url;
    a.download = `omop-erd-session-${timestamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [selectedSetId, nodes, cacheRef]);

  // Import session from JSON file (all sets)
  const importSession = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          let snapshot = JSON.parse(evt.target.result);

          // Migrate v1 if needed
          if (!snapshot.version || snapshot.version < 2) {
            snapshot = migrateV1(snapshot);
            if (!snapshot) {
              alert('Invalid session file.');
              return;
            }
          }

          if (!snapshot.activeSetId || !snapshot.sets) {
            alert('Invalid session file.');
            return;
          }

          restoreSession(snapshot);
          // Also save to localStorage
          localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
        } catch {
          alert('Failed to parse session file.');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }, [restoreSession]);

  // Clear saved session
  const clearSession = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { loadFromStorage, exportSession, importSession, clearSession };
}

export { serializeNodes };
