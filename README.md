# SysBio CDM Explorer

A React + Vite single-page app for exploring and demonstrating multi-omics data structured
under a SysBio-extended OMOP Common Data Model (CDM). The app combines:

- An interactive ERD canvas with per-row foreign-key resolution, polymorphic-FK rendering,
  and animated link tracing.
- Three data-quality and cohort-exploration dashboards (Coverage, Linkage, Query,
  Dictionary) that operate on the same loaded payload.
- A set-based table layout system so the same underlying data can be presented through
  multiple curated views (the included **cases** illustrate the architectural decisions
  behind the SysBio extension).

The visual story the app tells is "given these custom additions to OMOP, how do queries
involving omics data still resolve through standard OMOP joins?" Each bundled case
demonstrates one such pattern.

---

## Quickstart

Requirements: Node 18+ and npm.

```bash
npm install
npm run dev
```

The dev server runs at `http://localhost:5173`. Pick a case from the dropdown in the
header. Data for that case auto-loads from `public/data/cases/<setId>.json` and is
rendered onto the canvas. Switch cases at any time — the canvas re-renders with the
new set's table layout and data.

For a production build:

```bash
npm run build      # → dist/
npm run preview    # serve dist/ locally
```

---

## Bundle layout

```
.
├── index.html              # Vite entry
├── package.json            # Dependencies + scripts
├── postcss.config.js       # Tailwind hookup
├── tailwind.config.js
├── vite.config.js          # Vite + vitest config
├── public/
│   └── data/
│       ├── manifest.json   # Auto-loaded patient files at startup
│       ├── patients/       # Files listed in manifest
│       └── cases/          # Per-case data, fetched on set switch
├── schemas/
│   ├── tables/             # One JSON file per OMOP table definition
│   ├── sets/               # Curated layouts; each = one item in SetSelector
│   ├── concept_names.json  # Concept_id → {name, vocabulary, domain} lookup
│   ├── concept_names.db    # Same content, indexed SQLite (for offline use)
│   └── polymorphic_fk_map.json   # *_field_concept_id → target table/column
├── src/
│   ├── App.jsx             # Top-level layout + tab routing + canvas wiring
│   ├── components/         # Canvas + UI components
│   ├── components/tabs/    # Dashboard tabs (Coverage/Linkage/Query/Dictionary)
│   ├── hooks/              # Custom React hooks (data loader, tracer, persistence)
│   └── utils/              # Pure helpers (schema loader, resolvers, query, etc.)
└── docs/
    ├── architecture.md
    ├── data-format.md
    ├── canvas-guide.md
    ├── dashboard-tabs.md
    └── roadmap.md
```

---

## What the documentation covers

| File | What it answers |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | How the pieces fit together — schema loader, edge resolver, dim cascade, tracer, dashboards |
| [`docs/data-format.md`](docs/data-format.md) | The exact JSON shape for table schemas, set definitions, patient files, the concept dictionary, and the polymorphic FK map |
| [`docs/canvas-guide.md`](docs/canvas-guide.md) | Every interactive element on the ERD canvas and what it does |
| [`docs/dashboard-tabs.md`](docs/dashboard-tabs.md) | What each non-ERD tab computes and shows |
| [`docs/roadmap.md`](docs/roadmap.md) | Known issues, deferred features, and ideas for future contributors |

---

## Reference databases

The bundle ships:

- `schemas/concept_names.json` and `schemas/concept_names.db` — the **curated** SysBio
  concept dictionary (~270 entries). This is the source of truth used by the React app
  for concept-name resolution.

If you need to verify or expand the dictionary, place a full Athena `CONCEPT.csv` dump
at `reference/CONCEPT.csv` (peer of this folder, not bundled). Use a one-liner:

```python
import sqlite3, csv
con = sqlite3.connect('reference/athena_concept.db')
con.executescript("""
CREATE TABLE concept (
  concept_id INTEGER PRIMARY KEY, concept_name TEXT, domain_id TEXT,
  vocabulary_id TEXT, concept_class_id TEXT, standard_concept TEXT,
  concept_code TEXT, valid_start_date TEXT, valid_end_date TEXT,
  invalid_reason TEXT
);
""")
with open('reference/CONCEPT.csv') as f:
    next(f)  # skip header
    con.executemany("INSERT INTO concept VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (line.rstrip('\n').split('\t') for line in f))
con.commit()
```

…then cross-check the curated dictionary against it. See
[`docs/architecture.md`](docs/architecture.md) for the existing audit script.

---

## License

Internal SysBio / AMP project. License terms TBD before public release.
