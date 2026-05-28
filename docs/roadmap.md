# Roadmap

Features discussed and either deferred or partially implemented, plus known
issues. Update this as items get picked up or scope shifts.

## Known issues

### FACT_RELATIONSHIP "simultaneous" trace animation
**Status:** Built but visually wrong. The BFS now emits both outgoing edges of
a FACT_RELATIONSHIP row as a single hop group, the active edge Set contains
both ids, and `DimmableEdge` correctly applies `isTracerEdge=true` to both.
Yet the user reports the two animations still appear staggered, with unrelated
hops interleaving.

Likely cause: the per-edge draw-stroke CSS animation has its own duration
(`HOP_DURATION` ms) and isn't synchronized across two `DimmableEdge` instances
mounting at slightly different times. The animation-start time of an SVG
element depends on when its `style.animation` value is applied, and React
batching may stagger them.

**Possible fixes:**
- Force a synchronous restart by toggling the animation property to `none`
  for one frame, then re-applying.
- Replace the per-edge CSS animation with a single tracer-driven JS timer that
  drives `strokeDashoffset` on both edges via `requestAnimationFrame`.
- Use Web Animations API (`element.animate()`) with shared `currentTime`
  control across both elements.

### Concept-dictionary audit gaps
Four entries still differ from Athena and require human judgment:

| ID | Issue | Ours | Athena |
|---|---|---|---|
| `4136441` | Name | "Apolipoprotein E genotype determination" | "Apolipoprotein E gene" |
| `4160510` | Domain | "Meas Value" | "Condition" |
| `4303445` | Domain | "Procedure" | "Observation" |
| `44498217` | Not in Athena dump | "Blood", ICDO3 | (no entry; ICDO vocabularies weren't in the downloaded dump) |

### incorrect-concept references in case data
Three case data files still reference concept_ids that, while technically valid
OMOP concepts, are semantically wrong for the columns they sit in. Filed as
content corrections owned by the data author:

- `data_multiplexed_assay.json` — SPECIMEN.specimen_concept_id = 4112328
  ("Difficulty moving tongue") and anatomic_site_concept_id = 4022087
  ("Salmonella Norwich") / 4133058 ("Deep parotid lymph node") /
  4225677 ("Genus Frullania").
- `case_3_child_specimens.json` — same patterns.

The concepts themselves are kept in the dictionary (they're real Athena
entries); the data references are what need updating.

### Inactive cohort case data
`data_overlapping_cohorts.json` uses concept_id `1147314` (`person` — the
Table-class metadata concept) at `COHORT_DEFINITION.subject_concept_id` where
the Field-class `1147026` (`person.person_id`) was meant. Left as-is per user
direction since the cohort case is no longer in active demo rotation.

## Deferred features

### Two-endpoint trace mode
Lets the user shift-click an origin row, then shift-click a target row, and
animate only the **shortest path** between them through the FK graph.

Sketch:
1. Add a "Trace mode" toggle in the header. When armed, the next shift+click
   sets the origin (highlighted in a distinct color). The second shift+click
   sets the target.
2. Use bidirectional BFS from origin and target to find shortest path.
3. Animate only the edges on that path. Edges off the path go invisible.
4. After hold, restore canvas.

Estimated effort: 1–2 hours. The hardest part is the UI affordance to make
"armed for second click" obvious.

### Per-edge elbow-distance resize
Alt+scroll on an edge (not on a table) to nudge its midpoint left/right or
up/down, untangling visual jam in dense regions.

Sketch:
1. Add `elbowOffset` to per-edge data (default 0). The midpoint X in
   `buildCappedStepPath` becomes `(sx + tx) / 2 + elbowOffset`.
2. Attach a wheel handler to `DimmableEdge`'s invisible click target.
3. Store offsets in a `Map<edgeId, number>` lifted into App state so they
   persist with the layout.

**UX gotcha (carry-over from the user's question):** bundled edges represent
multiple underlying edges. Adjusting the elbow on a bundle adjusts all N of
them. Either (a) block elbow resize on bundles with a tooltip "Hide some
edges first to disambiguate," or (b) apply uniformly with a warning. Decide
before building.

Estimated effort: 1–2 hours including the bundled-edge UX.

### Polymorphic patient-attribution walker
Currently the patient-attribution walker (`utils/patientAttribution.js`) has
five attribution flavors: `direct`, `fk`, `shared_fk`, `fact_relationship`,
`global`. It doesn't follow polymorphic FK chains — e.g., from FILE_ASSET via
OBSERVATION.observation_event_id (polymorphic resolver) to OBSERVATION.person_id.

Most cases don't need this because FILE_ASSET is typically shared across
patients (no single attribution). But if a future case needs polymorphic
attribution, the walker needs a sixth flavor:

```jsonc
"patientAttribution": {
  "via": "polymorphic_event",
  "throughTable": "OBSERVATION",
  "resolverColumn": "obs_event_field_concept_id",
  "eventColumn": "observation_event_id",
  "expectsConceptId": "2000000102"
}
```

The walker would: find OBSERVATION rows whose resolver = the given concept_id,
match `event_id` against this row's PK, then attribute via that OBSERVATION
row's `person_id`.

### Better directional cue for "incoming" trace hops
When BFS revisits a previously-touched table via an incoming edge (e.g.,
clicked PROC; later hop animates OBS → PERSON, where PERSON was visited at
hop 1), the animation runs source→target like every other edge with no
visual hint that "this connects back to PERSON, which you already saw."

Two lighter approaches:

- **Reverse the animation direction** for incoming hops (draw target→source
  instead of source→target). Chevrons stay static and point in FK direction;
  only the stroke-draw flips.
- **Brief flash on the previously-visited row** right before the incoming hop
  animates.

### About tab
Original backlog item (#23 in the task tracker). The old dashboard had a
short About / Help tab; the React app needs an equivalent so users can find
documentation without leaving the app.

### Stage B edge routing
Original backlog item (#24). Replace the per-source-table lane offset with
a proper Manhattan-routing pass that avoids overlapping segments and
crossing nodes. Currently overlapping edges from different source tables in
the same corridor can stack visually.

## Not deferred — intentional design choices

### No concept-graph dependency
The app intentionally doesn't load the full OMOP CONCEPT_RELATIONSHIP or
CONCEPT_ANCESTOR tables. Concept names are looked up in a curated dictionary
(~270 entries). Loading the full vocabulary (~8M concepts) was prototyped
but adds 1.2GB to the bundle and provides no rendering benefit. Use the
external `reference/athena_concept.db` for verification, not as a runtime
dependency.

### Session state is browser-local
Layouts and dim states persist to `localStorage` under a versioned key.
There's no server-side persistence. To share a layout across machines or
users, export → JSON → re-import. Bump the storage-key version when set IDs
change incompatibly so users don't get stuck on stale state.

### One bundle, all cases
Cases are layered: each adds its own schema (if new tables) plus a set and
a data file. There's no per-case sub-bundle. Add a case = add a few files,
rebuild. See [`data-format.md`](data-format.md#adding-a-new-case-worked-example).
