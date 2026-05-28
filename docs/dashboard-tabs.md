# Dashboard tabs

Non-ERD tabs operate on the same `rawTableData` payload the canvas uses, so
switching tabs never re-loads data.

## Currently disabled

- **Coverage** — the per-patient column was stuck on a single patient and the
  table axis only included canonical OMOP tables (custom extension tables like
  ASSAY, FILE_ASSET, PROVIDER were missing). Needs a rewrite that uses the full
  visible schema and the unfiltered patient set, not the canvas's
  currently-selected patient. Restore by un-commenting the import + TAB entry
  + render block in `src/App.jsx`. The tab code itself is untouched.
- **Linkage** — the intact/dangling/resolver-missing classification was returning
  wrong counts. The polymorphic-chain resolver in `utils/linkage.js` doesn't
  handle the FACT_RELATIONSHIP + visit_occurrence_id bridge used in the
  `case_*_full_bridge` examples. Restore by un-commenting the import + TAB entry
  + render block in `src/App.jsx`. The tab code itself is untouched.
- **About** — placeholder with no content. Restore the same way once content
  exists.
- **Query → Population (Sankey) view** — only the visualizer was unreadable.
  The criteria builder and Individual view are still active. `PopulationView`
  is still defined in `QueryTab.jsx`; restore by un-commenting the view-mode
  `<select>` and the ternary branch in the same file.

## Coverage

Per-patient × per-table heatmap of row counts. Quick answer to "which patients
have data in which tables?"

- Rows: one per `person_id` in the loaded data.
- Columns: one per table referenced by any row.
- Cell color intensity scales with row count for that patient/table pair.
- Hover shows the exact count and per-table totals.

Patient attribution comes from the declarative `patientAttribution` blocks on
each table schema (see [`data-format.md`](data-format.md)). Tables marked
`via: "global"` are excluded from the heatmap because they aren't per-patient.

## Linkage

Foreign-key sanity check across the loaded data. Tabulates for each canonical
OMOP relationship: how many rows resolved, how many were dangling (FK pointed
at a non-existent row), how many had a missing resolver column.

Particularly useful for verifying polymorphic FK chains end-to-end, e.g.,
"every MEASUREMENT.measurement_event_id should resolve to a SPECIMEN.specimen_id
via fact_relationship + visit_occurrence_id." The tab walks that chain and
reports ok/dangling/resolver-missing counts.

## Query (cohort builder)

Per-patient cohort filter. Build a list of criteria, each one a `(table, column,
operator, value)` tuple — e.g., `CONDITION_OCCURRENCE.condition_concept_id = 378419`,
`MEASUREMENT.value_as_number ≥ 5`, `OBSERVATION has-row`,
`VISIT_OCCURRENCE.visit_concept_id is empty`. Each criterion can be inverted
with **NOT**, and the whole list combines under a global **AND** or **OR**.

Evaluation walks every loaded patient through the criteria in the order you
entered them. For each criterion the engine pulls that patient's rows in the
named table and tests them; the criterion passes if any row satisfies the
comparison (NOT flips the result). A patient is included when their combined
pass/fail evaluates true under AND/OR.

Two views render the same evaluation:

- **Population (Sankey-style)** — All patients animate left-to-right through
  one gate per criterion; the drop-off at each gate is visible.
- **Individual** — Two lists (included / excluded). Click a patient to see their
  pass/fail trace through every gate in order.

A collapsible panel at the bottom shows the equivalent compiled SQL — what the
same query looks like against an OMOP warehouse, so the JSON criteria stay
round-trippable to standard SQL tooling.

**Operators:**

| Op | Semantics |
|---|---|
| `=` | Cell equals value |
| `in` | Cell is in a comma-separated list of values |
| `has-row` | Patient has ≥1 row in this table (column/value ignored) |
| `is-null` |