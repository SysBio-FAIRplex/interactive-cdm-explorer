# Architecture

## Data flow at a glance

```
manifest.json ─┐                        ┌─→ CoverageTab
patient JSONs ─┼─→ rawTableData (state) ─┼─→ LinkageTab
case JSONs    ─┘            │           ├─→ QueryTab
                            │           ├─→ DictionaryTab
                            ▼           │
            replaceCanvasRows() (push   └─→ ERD nodes (per-table)
            rows into node.data.rows                │
            once the set is selected)               ▼
                                            useEdgeResolution()
                                            ├─ standard FK edges
                                            ├─ polymorphic FK edges
                                            └─ fact_relationship edges
                                                    │
                                                    ▼
                                            edgesWithDimState
                                            (apply dim cascade)
                                                    │
                                                    ▼
                                            bundledEdges (group
                                            same src→tgt → 1 visual)
                                                    │
                                                    ▼
                                            <ReactFlow> rendering
```

## Major modules

### `src/utils/schemaLoader.js`
Eagerly imports every JSON under `/schemas/tables/*.json` and `/schemas/sets/*.json`
at build time via `import.meta.glob`. Builds two lookup dicts:

- `tableDefs[tableName] → table schema`
- `setDefs[setId] → set definition`

Adding a new table is "drop a JSON file in `schemas/tables/` and rebuild." Same for
sets.

### `src/hooks/useDefaultDataLoader.js`
On mount, fetches `/data/manifest.json`. If present and lists patient files, fetches
each one, merges all `rows` into a single `tableData` object keyed by table name,
and calls `onData(tableData, labels)`. Failures are non-fatal — the app degrades to
"no data loaded" and waits for the user to switch sets (which auto-fetches case data).

### `src/hooks/useEdgeResolution.js`
Reads node data from React Flow's store, builds a primary-key index per table, then
walks every row to emit three edge categories:

1. **Standard FK** — column has `fk: { table, column }` and the value matches a row
   in the target table.
2. **Polymorphic FK** — column has `polymorphicFK: { role: 'event_id', resolverColumn }`.
   Looks up the resolver column's value in `polymorphic_fk_map.json` to find the
   target table/column dynamically.
3. **FACT_RELATIONSHIP** — for each row, resolves both sides via
   `domain_concept_id_N` → target table, then matches `fact_id_N`.

Each emitted edge carries `data.srcRowIdx`, `data.tgtRowIdx`, and (for bundled
edges) a list of underlying ids that got collapsed into it.

### `src/App.jsx` — edge-state pipeline
Two layered `useMemo`s:

1. **`edgesWithDimState`** wraps every resolved edge with the current dim state
   (`tableDimmed`, `rowDimmed`, `personEdgeAction`, tracer flags, stem-length,
   flipped-handle).
2. **`bundledEdges`** groups by `(source | target | tgtRowIdx | fkType | targetHandle)`.
   Multi-edge groups become one `bundle-...-xN` edge with a `×N` label and a
   `bundleEdgeIds` list. Single-edge bundles pass through unchanged.

Tracer state (`isTracerEdge`, `isDrawnEdge`, `isInChain`) is re-checked against
the **bundle id** during bundling so animations actually trigger on bundled edges.

### `src/components/DimmableEdge.jsx`
Single React Flow edge component handling every rendered edge. Computes a stepped
path with capped stems (`buildCappedStepPath`) and applies a per-source-table
lateral lane offset so parallel edges don't overlap. Renders:

- An invisible wide path for click hit-testing (~20px).
- The main `<BaseEdge>` with stroke style derived from the dim cascade.
- Inline gradient (`<linearGradient>`) for polymorphic and fact_relationship edges.
- Two directional chevrons riding the path via SVG `<textPath>`.
- Optional `×N` bundle badge at the midpoint.
- During an active trace hop: electric-blue draw-stroke animation with pulsing glow.

### `src/hooks/useConnectionTracer.js`
Implements the **shift+click trace** feature. BFS from the clicked row outward,
emitting one hop per edge in `[outgoing → incoming]` order at each visited row.
Special case: when visiting a FACT_RELATIONSHIP row, both its outgoing edges are
emitted as a single hop group so they animate simultaneously. Caps the sequence
at 20 edges to keep total animation under ~50s.

Per hop: sets the active edge id(s), waits `HOP_DURATION` ms, marks them as
"drawn", advances `activeIdx`. After the last hop, holds the chain for
`HOLD_DURATION` then auto-cancels.

### Dim cascade
Multiple dim conditions are evaluated in priority order in `DimmableEdge`:

```
1. tracer-active → off-chain edges become invisible
2. global dim (tracer + chain) → drawn edges dimmed but keep native color
3. table dim or row dim or person-action → 12% opacity
4. local dim (double-click toggle) → same
5. default → 100% opacity
```

### Session persistence (`useSessionPersistence.js`)
Auto-saves canvas state (active set, per-set serialized nodes) to localStorage
under a versioned key (`sysbio-cdm-cases-session-v1`). On mount, restores the
snapshot if present. Import/export JSON for sharing layouts across machines.

The storage key is versioned so bumping it (when set IDs change incompatibly)
invalidates stale caches on the next launch.

### Patient attribution (`utils/patientAttribution.js`)
Declarative walker. Each table schema can carry a `patientAttribution` block
specifying how to resolve a row to one or more `person_id`s:

- `via: "direct"` — table has its own `person_id` column.
- `via: "fk", column, table` — resolve through a FK to another table.
- `via: "shared_fk", column, throughTable` — multi-patient case (e.g.,
  FILE_ASSET shared across patients via dataset_id on ASSAY).
- `via: "fact_relationship"` — walk through FACT_RELATIONSHIP rows.
- `via: "global"` — no per-patient attribution (reference table).

If the block is missing, the data validator surfaces an amber "missing
patientAttribution" warning on that table.

## Concept resolution

`utils/conceptResolver.js` looks up concept_id values against
`schemas/concept_names.json`. Used in:

- Table cells (`Cell` in `TableNode.jsx`) to show "Male" beside `8507`.
- DictionaryTab to surface every concept in the loaded data with its name.
- Validator badges where a concept appears in the wrong domain.

## Testing

`npm test` runs Vitest in jsdom (test files in `src/__tests__/`). The bundle
ships with the test directory pruned to keep the deliverable lean; restore the
folder from the upstream repo to re-run them.

## Build artifacts

`npm run build` produces a single-page bundle in `dist/`:

- `dist/index.html` — Vite's HTML wrapper
- `dist/assets/index-*.js` — ~520KB minified (~160KB gzipped)
- `dist/assets/index-*.css` — ~40KB (~8KB gzipped)
- `dist/data/...` and `dist/schemas/...` — copied from `public/` and `schemas/`

The output is static and deployable to any HTTP server.
