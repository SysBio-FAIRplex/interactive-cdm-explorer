# Data and schema file formats

All files are JSON. This page is the complete spec — if your file doesn't match the
shapes below, the app will silently degrade (no edges, missing rows, etc.).

## Table schemas (`schemas/tables/<table>.json`)

One file per OMOP table.

```jsonc
{
  "tableName": "OBSERVATION",           // UPPERCASE, matches data row.table values
  "primaryKey": "observation_id",       // column name, must exist in columns[]

  "columns": [
    {
      "name": "observation_id",
      "type": "integer",                // metadata only — type is not enforced
      "isPK": true                      // marks the PK column
    },
    {
      "name": "person_id",
      "type": "integer",
      "fk": {                           // standard FK declaration
        "table": "PERSON",
        "column": "person_id"
      }
    },
    {
      "name": "observation_event_id",
      "type": "bigint",
      "polymorphicFK": {                // polymorphic FK declaration
        "role": "event_id",
        "resolverColumn": "obs_event_field_concept_id"
      }
    },
    {
      "name": "obs_event_field_concept_id",
      "type": "integer",
      "polymorphicFK": {
        "role": "field_resolver",
        "eventColumn": "observation_event_id"
      }
    }
  ],

  "patientAttribution": {               // optional — drives data validator + dashboards
    "via": "direct"                     // see Patient attribution section below
  }
}
```

### FK directionality
The `fk` block goes on the **child table's** FK column. `OBSERVATION.person_id`'s
`fk` points at `PERSON.person_id`. The arrow on the canvas flows
OBSERVATION → PERSON (child → parent).

### Polymorphic FK pairs
Polymorphic FKs come in two-column pairs:

- The **event_id** column holds the target row's PK as a value.
- The **field_resolver** column holds a concept_id whose entry in
  `polymorphic_fk_map.json` tells the resolver which table that PK lives in.

Both columns must carry a `polymorphicFK` block. The resolver only emits edges
from `role: "event_id"` columns; the `field_resolver` declaration exists so the
UI can render a dropdown of valid resolver values.

### Patient attribution declarations
Tells the dashboards how to attribute a row to one or more `person_id`s:

| `via` | Other keys | Use when |
|---|---|---|
| `direct` | — | The table has its own `person_id` column |
| `fk` | `column`, `table` | Resolve through a FK (e.g., MEASUREMENT.specimen_id → SPECIMEN.person_id) |
| `shared_fk` | `column`, `throughTable` | Many-to-one cases (e.g., FILE_ASSET shared across patients via ASSAY.dataset_id) |
| `fact_relationship` | — | Walk via FACT_RELATIONSHIP rows |
| `global` | — | Reference table with no per-patient attribution (PROVIDER, CARE_SITE, etc.) |

`fallback` (optional): another attribution block to try when the primary fails.
Example: FILE_ASSET attributes via `assay_id`, falling back to `shared_fk` on
`dataset_id` when `assay_id` is empty.

## Set definitions (`schemas/sets/<setId>.json`)

A curated table layout. Each set becomes one option in the SetSelector dropdown.

```jsonc
{
  "setId": "case_1_full_bridge",
  "displayName": "Case 1: Full bridge — single person, single dataset",

  "tables": [
    {
      "tableName": "PROVIDER",
      "position": { "x": 0, "y": 0 },   // pixel offset on the canvas
      "visible": true                    // shown by default; toggle in TableToggle
    },
    {
      "tableName": "PERSON",
      "position": { "x": 400, "y": 0 },
      "visible": true
    }
    // … repeat for every table in this view
  ]
}
```

Only tables listed here are eligible to appear on the canvas for this set.
`visible: false` entries are hidden by default but available in the TableToggle
dropdown to surface on demand.

## Patient data files (`public/data/cases/<setId>.json` or `public/data/patients/*.json`)

Holds the row data for a case.

```jsonc
{
  "_README": "Optional free-text comment, ignored by the loader",

  "rows": [
    {
      "table": "PERSON",
      "values": {
        "person_id": "SYSBIO-P001",
        "gender_concept_id": "8507",
        "year_of_birth": "1953"
      }
    },
    {
      "table": "OBSERVATION",
      "values": {
        "observation_id": "OBS-001",
        "person_id": "SYSBIO-P001",
        "observation_concept_id": "44816633"
      }
    }
    // … one entry per row
  ]
}
```

Notes:
- `table` must match a `tableName` from `schemas/tables/`.
- `values` keys must match column names from that table's schema (extras are
  ignored, missing values render as blank cells).
- All values are stored as strings; the resolver normalizes types internally.
- The loader walks `rows` in order, accumulating per-table arrays in `tableData`.

## Manifest (`public/data/manifest.json`)

Controls the **auto-loaded dataset at app startup**. Optional. If absent, the app
boots empty until you pick a set.

```jsonc
{
  "name": "Case 1: Clinical file (auto-loaded)",
  "patients": {
    "path": "patients",                       // folder under /data/
    "files": ["case_clinical_file.json"]      // each is fetched and merged
  },
  "generated": "2026-05-26"
}
```

## Concept dictionary (`schemas/concept_names.json` + `.db`)

```jsonc
{
  "8507": {
    "name": "Male",
    "vocabulary": "Gender",
    "domain": "Gender"
  },
  "32669": {
    "name": "Specimen to Measurement",
    "vocabulary": "Relationship",
    "domain": "Relationship"
  }
}
```

- Keys are concept_id strings.
- `vocabulary` and `domain` should match Athena's canonical values where possible.
- The matching `.db` (SQLite) contains the same data in a single table named
  `concept(concept_id INTEGER PRIMARY KEY, concept_name, vocabulary_id, domain_id)`
  for ergonomic SQL-side queries.

The two files must stay in sync. Edit JSON first; regenerate the SQLite via the
script in `docs/architecture.md` (or whatever build script you wire up).

## Polymorphic FK map (`schemas/polymorphic_fk_map.json`)

```jsonc
{
  "fieldConceptIdMap": {
    "1147026":    { "table": "PERSON",                "column": "person_id" },
    "2000000101": { "table": "ASSAY",                 "column": "assay_id" },
    "2000000102": { "table": "FILE_ASSET",            "column": "file_asset_id" }
  },
  "domainConceptIdMap": {
    "36":  { "table": "SPECIMEN",    "column": "specimen_id" },
    "21":  { "table": "MEASUREMENT", "column": "measurement_id" },
    "27":  { "table": "OBSERVATION", "column": "observation_id" }
  }
}
```

- **`fieldConceptIdMap`** — used by the polymorphic FK resolver. Key is the
  `*_event_field_concept_id` value, value is the resolved table+column.
- **`domainConceptIdMap`** — used by the FACT_RELATIONSHIP resolver. Key is the
  `domain_concept_id_N` value, value is the resolved table+column for the
  corresponding `fact_id_N`.

Only concept_ids that act as polymorphic-FK targets belong here. Real OMOP
metadata concepts identify *tables* (class=Table) and *fields* (class=Field).
Polymorphic-FK targets are always Field-class concepts.

Adding a custom CDM extension table: pick a concept_id in the 2-billion private
range (>= 2,000,000,000), document it in `concept_names.json` with the metadata
table name, and add the corresponding entry here.

## Adding a new case (worked example)

1. **Add the table schema** if any tables are new. Drop `schemas/tables/foo.json`.
2. **Add the set definition.** Drop `schemas/sets/my_case.json` with the table
   list, positions, and visibility flags.
3. **Add the data.** Drop `public/data/cases/my_case.json` with the rows.
4. **Wire the case-loader.** Edit the `CASE_DATA_FILES` map in `src/App.jsx`
   to add `my_case: 'my_case.json'`.
5. **Update concepts.** If your data uses any new concept_ids, add them to
   `schemas/concept_names.json` (and regenerate `.db`).
6. **Refresh.** Vite picks up the new files via `import.meta.glob`.

The SetSelector dropdown will show your new case on the next reload.
