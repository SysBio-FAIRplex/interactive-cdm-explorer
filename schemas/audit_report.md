# Concept dictionary audit vs. Athena CONCEPT table

Source of truth: /tmp/case_bundle_v2/schemas/concept_names.json  (264 entries)
Reference: /sessions/inspiring-sharp-dirac/mnt/cdm_dashboards/reference/athena_concept.db  (7,994,757 concepts)

## Summary
- Agree with Athena: **243**
- Name mismatch only: **13**
- Domain mismatch only: **2**
- Vocabulary mismatch only: **0**
- Multiple mismatches: **1**
- Not in Athena (probable custom): **3**
- Kept custom (2-billion-range, not expected in Athena): **2**

## Name mismatches (13)
| ID | Our name | Athena name | Our domain | Athena domain | Our vocab | Athena vocab | Diff |
|---|---|---|---|---|---|---|---|
| 1074624 | Monocytes | Monocyte specimen | SPECIMEN | Specimen | SNOMED | SNOMED | name |
| 2213558 | Psychiatric evaluation of hospital records, other psychiatric reports, psychometric and/or projective tests and other accumulated data for medical diagnostic purposes | Psychiatric evaluation of hospital records, other psychiatric reports, psychometric and/or projective tests, and other accumulated data for medical diagnostic purposes | Procedure | Procedure | CPT4 | CPT4 | name |
| 3011498 | [APOE gene mutations found [Identifier] in Blood or Tissue by Molecular genetics method Nominal](https://athena.ohdsi.org/search-terms/terms/3011498) | APOE gene mutations found [Identifier] in Blood or Tissue by Molecular genetics method Nominal | Measurement | Measurement | LOINC | LOINC | name |
| 3029139 | [APOE gene alleles e2 and e3 and e4 [Identifier] in Blood or Tissue by Molecular genetics method Nominal](https://athena.ohdsi.org/search-terms/terms/3029139) | APOE gene alleles e2 and e3 and e4 [Identifier] in Blood or Tissue by Molecular genetics method Nominal | Measurement | Measurement | LOINC | LOINC | name |
| 3031465 | [APOE gene allele 1 [Identifier] in Blood or Tissue by Molecular genetics method](https://athena.ohdsi.org/search-terms/terms/3031465) | APOE gene allele 1 [Identifier] in Blood or Tissue by Molecular genetics method | Measurement | Measurement | LOINC | LOINC | name |
| 3032354 | [APOE gene allele 2 [Identifier] in Blood or Tissue by Molecular genetics method](https://athena.ohdsi.org/search-terms/terms/3032354) | APOE gene allele 2 [Identifier] in Blood or Tissue by Molecular genetics method | Measurement | Measurement | LOINC | LOINC | name |
| 38004225 | Genetics Clinic / Center | Ambulatory Genetics Clinic / Center | Visit | Visit | NUCC | NUCC | name |
| 40768722 | [Speech [UPDRS]](https://athena.ohdsi.org/search-terms/terms/40768722) | Speech [UPDRS] | Observation | Observation | LOINC | LOINC | name |
| 4121980 | Post-Mortem Period | Postmortem period | Meas Value | Meas Value | SNOMED | SNOMED | name |
| 4124267 | Post-Mortem Tissue Sample | Postmortem tissue specimen | Specimen | Specimen | SNOMED | SNOMED | name |
| 4136441 | Apolipoprotein E genotype determination | Apolipoprotein E gene | Observation | Observation | SNOMED | SNOMED | name |
| 4169175 | Mini-Mental State Exam | Mini-mental state examination | Measurement | Measurement | SNOMED | SNOMED | name |
| 44816633 | [Health data repository [Identifier]](https://athena.ohdsi.org/search-terms/terms/44816633) | Health data repository [Identifier] | Observation | Observation | LOINC | LOINC | name |

## Domain mismatches (2)
| ID | Our name | Athena name | Our domain | Athena domain | Our vocab | Athena vocab | Diff |
|---|---|---|---|---|---|---|---|
| 4160510 | Postmortem result | Postmortem result | Meas Value | Condition | SNOMED | SNOMED | domain |
| 4303445 | Research Data Collection | Research data collection | Procedure | Observation | SNOMED | SNOMED | domain |

## Multiple-field mismatches (1)
| ID | Our name | Athena name | Our domain | Athena domain | Our vocab | Athena vocab | Diff |
|---|---|---|---|---|---|---|---|
| 44810921 | Research study follow-up | Research study follow-up | Procedure | Observation | Standard | SNOMED | domain,vocab |

## Concept IDs not in Athena (3)
| ID | Our name | Our domain | Our vocab |
|---|---|---|---|
| 212327 | Molecular sequence data | Condition | SNOMED |
| 303425 | Laboratory data interpretation | Procedure | SNOMED |
| 44498217 | Blood | Spec Anatomic Site | ICDO3 |

## Kept custom (private 2-billion range) (2)
- 2000000101: assay.assay_id (Metadata / CDM Extension (proposed))
- 2000000102: file_asset.file_asset_id (Metadata / CDM Extension (proposed))