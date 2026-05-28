import conceptNames from '../../schemas/concept_names.json';

export function getConceptName(conceptId) {
  if (!conceptId) return null;
  return conceptNames[String(conceptId)]?.name || null;
}

export function getConceptInfo(conceptId) {
  if (!conceptId) return null;
  return conceptNames[String(conceptId)] || null;
}
