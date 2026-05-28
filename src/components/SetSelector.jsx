import { getAllSetIds } from '../utils/schemaLoader';

const sets = getAllSetIds();

export default function SetSelector({ selectedSetId, onSelect }) {
  return (
    <select
      className="bg-gray-700 text-white text-sm rounded px-3 py-1.5 border border-gray-600 focus:outline-none focus:border-blue-400"
      value={selectedSetId || ''}
      onChange={(e) => onSelect(e.target.value || null)}
    >
      <option value="">Select a table set...</option>
      {sets.map((s) => (
        <option key={s.setId} value={s.setId}>
          {s.displayName}
        </option>
      ))}
    </select>
  );
}
