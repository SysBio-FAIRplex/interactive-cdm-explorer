# Canvas guide

What every interactive control on the ERD tab does.

## Header controls

| Control | What it does |
|---|---|
| **Set dropdown (SetSelector)** | Switches to a different case. Auto-fetches the matching data file from `public/data/cases/<setId>.json`. |
| **Tables (N/M) button** | Opens a dropdown of every table available in the current set. Checkboxes show/hide tables on the canvas. The `+N` chip next to a hidden table tells you how many additional edges would render between currently-visible tables if you enabled it. Click a visible table's name to zoom to it. |
| **Patients button** | Per-patient show/hide controls. Hide all, show all, or per-patient toggle. PERSON table also has per-row actions (Focus, Dim, Hide). |
| **Visit dropdown** | (When VISIT_OCCURRENCE is in the set) Restrict the canvas to rows belonging to a single visit. |
| **Fit View** | Re-fits all visible tables into the viewport. Also runs automatically after auto-load or set switch. |
| **Save / Restore Layout** | Export the current canvas state (positions, visible tables, typed values) to JSON. Import to restore. |
| **Reset Layout** | Wipes local session state (localStorage) and reloads, restoring the default arrangement. |
| **Info (i) — How to use** | In-canvas reference popover. Covers everything below in compact form. |

## Tables (per node)

| Interaction | Effect |
|---|---|
| **Drag header** | Reposition the table on the canvas. |
| **Click color square** | Pick a new color for this table's edges and nodes. |
| **DIM button** (header) | Dim all of this table's edges. Click again to restore. |
| **+ Add row** (footer) | Insert a blank row you can type into. |
| **Hover row → trash icon** | Delete that row. |
| **Click row label (R0, R1, …)** | Toggle dim on just that row's edges. |
| **Shift+click row label** | Start a connection trace from this row (see Tracing below). |
| **Alt+scroll on table** | Adjust the maximum stem length of edges leaving this table (helps untangle dense junctions). |

## Rows

### Cell display
Numeric cells whose column name ends in `_concept_id` resolve through
`concept_names.json` and display the concept name (e.g., `8507` → "Male"). Hover
shows the full concept ID, name, vocabulary, and domain. Click a cell to switch
to edit mode and see the raw ID.

### Row badges

| Badge | Meaning |
|---|---|
| **↺ N/M** (chain ribbon) | Row is position N in a self-referencing chain of length M. Color shifts teal → violet from chain start to tail. Self-ref edges are dropped in favor of this chip. |
| **N ↘** (merge density) | N incoming FK edges resolve to this row. **Clickable**: isolates incoming edges by dimming every edge that does NOT terminate on this row. Click again or press Esc to clear. The badge turns red while isolation is active. |

## Edges

### Edge types (color + line style)

| Style | Meaning |
|---|---|
| **Solid color** | Standard FK — the source column directly references the target table's PK. Color comes from the source table. |
| **Dashed gradient** | Polymorphic FK — the edge is determined by a `*_field_concept_id` resolver column. Gradient flows from source-table color to target-table color. |
| **Dashed dual gradient** | FACT_RELATIONSHIP — the edge resolves through a `domain_concept_id` + `fact_id` pair on each side. |
| **× N badge** | This visual edge is a bundle of N underlying edges that share the same source/target row. Hover for the breakdown. |

### Edge interactions

| Interaction | Effect |
|---|---|
| **Double-click edge** | Toggle dim on just this edge. |
| **Alt+scroll on table** | Adjust stem lengths of edges leaving that table (not per-edge). |
| **Dim All / Restore All** | In the EdgeLegend (bottom-right), toggle to dim/restore every edge at once. Double-click an individual edge in dim-all mode to single-restore it. |

### Directional chevrons
Two `››` chevrons ride each path, oriented along the path tangent. They point in
the FK direction (source-row holding-FK → target-row holding-PK). Chevrons remain
visible during tracing.

## Tracing (shift+click)

Shift+click a row label to start a trace from that row. The tracer walks the
foreign-key graph outward via BFS:

1. Active hop is electric blue, thicker, with a pulsing glow.
2. Drawn (completed) hops keep their native color but dim to ~35%.
3. Every edge NOT in the chain becomes invisible.
4. After the last hop, the chain holds visible briefly, then the canvas restores
   to normal.

**Hop order:**
- At each visited row, **outgoing edges fire before incoming edges**. "Outgoing"
  means an FK column on this row points elsewhere; "Incoming" means another row
  references this row's PK.
- When the BFS visits a FACT_RELATIONSHIP row, both of its outgoing edges
  (to fact_id_1's and fact_id_2's resolved targets) emit as a single hop group.

Cancel with **Esc**. Shift+click the same origin row to toggle off.

The sequence is capped at 20 hops to keep traces bounded; longer chains
truncate silently.

## Edge bundling

When multiple edges share the same source-table → target-row geometry (e.g., 5
OBSERVATION rows all point at the same FILE_ASSET via polymorphic FK), they
collapse into one visual edge with a `× 5` badge. The bundle inherits its
representative edge's path and color. Tracing animates the bundle as a single
hop, not the underlying 5 — which matches what the user sees.

## Keyboard shortcuts

| Key | Action |
|---|---|
| **Esc** | Cancel active trace, clear active row isolation |
| **Alt + scroll** (over a table) | Adjust that table's edge stem length |

(Most other interactions are mouse-driven.)
