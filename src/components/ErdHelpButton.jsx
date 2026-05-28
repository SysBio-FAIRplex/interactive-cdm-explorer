import { useState, useRef, useEffect } from 'react';

/**
 * ErdHelpButton — small "?" in the ERD-tab header. Toggles a popover
 * documenting every interactive feature of the canvas. The popover closes
 * on outside click or Escape.
 */
export default function ErdHelpButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-gray-300 hover:text-white text-xs border border-gray-600 rounded px-2 py-1 hover:border-gray-400 flex items-center gap-1"
        aria-label="ERD canvas help"
        title="How does the ERD canvas work? (drag, dim, trace, expand…)"
      >
        <span aria-hidden="true">ⓘ</span>
        How to use
      </button>
      {open && (
        <div
          className="absolute right-0 top-full mt-2 w-[460px] max-w-[90vw] bg-white text-gray-800 border border-gray-200 rounded-md shadow-xl p-4 text-xs leading-relaxed z-50"
        >
          <div className="font-semibold text-sm mb-2">ERD canvas — what you can do</div>

          <Section title="Tables">
            <Item label="Drag">Click and drag a table's header to reposition it on the canvas.</Item>
            <Item label="Zoom to one">Open the <strong>Tables</strong> dropdown in the header and click a table name to fly to it.</Item>
            <Item label="Show/hide">Use the <strong>Tables</strong> checkboxes to hide tables not relevant to what you're inspecting. Hidden tables stash their row data — toggle back on to restore.</Item>
            <Item label="Recolor">Click a table's color square in its header to pick a new color for that table's edges and nodes.</Item>
            <Item label="Dim">Click the <strong>DIM</strong> button in a table's header to dim all of that table's edges. Click again to restore.</Item>
          </Section>

          <Section title="Rows">
            <Item label="Add row">Click the <strong>+ Add row</strong> footer in any table to insert a blank row you can type values into.</Item>
            <Item label="Delete row">Hover the row label, then click the trash icon that appears.</Item>
            <Item label="Click row label">Dims (or restores) just that row's edges, without affecting the rest of the table.</Item>
            <Item label="Shift+click row">Isolates that record's full FK chain. Walks every edge connected to the row in both directions (upstream parents AND downstream children), highlighting each in turn with an animated trace, and dims every table NOT on the chain so the connected subgraph stands out. Useful for tracing where a record came from and what depends on it. Press <strong>Esc</strong> to cancel.</Item>
          </Section>

          <Section title="Patients">
            <Item label="Isolate one">Open the <strong>Patients</strong> dropdown in the header, click <em>Hide all</em>, then re-check the one patient you want to focus on.</Item>
            <Item label="Restore all">Open the <strong>Patients</strong> dropdown → <em>Show all</em>.</Item>
            <Item label="Per-row actions">In the PERSON table, the small ● next to each person_id opens a menu — Focus (highlight this patient, dim others), Dim (gray out their rows), Hide (remove their rows entirely), or Clear.</Item>
          </Section>

          <Section title="Edges">
            <Item label="Solid color">Standard FK — the source column directly references the target table's primary key.</Item>
            <Item label="Dashed gradient">Polymorphic FK — the edge is determined by a separate <code>*_field_concept_id</code> resolver column. The target table depends on which concept_id is selected.</Item>
            <Item label="Dashed dual gradient">FACT_RELATIONSHIP — the edge resolves through a <code>domain_concept_id</code> + <code>fact_id</code> pair on each side of the relationship.</Item>
            <Item label="Dim All / Restore All">Top-right legend → toggle to dim/restore every edge at once. Double-click an individual edge in dim-all mode to single-restore it.</Item>
          </Section>

          <Section title="Row badges">
            <Item label="↺ N/M">Chain ribbon. Row is position N in a self-referencing chain of length M (e.g., <code>preceding_visit_occurrence_id</code>). External self-ref edges are dropped in favor of this chip — color shifts from teal at the start of the chain to violet at the tail.</Item>
            <Item label="N ↘">Merge-density badge — N incoming FK edges resolve to this row. <strong>Clickable</strong>: click it to isolate (dim every edge that does NOT terminate on this row). Click again or press Esc to clear. The badge turns red while isolation is active.</Item>
          </Section>

          <Section title="Canvas">
            <Item label="Fit View">Header button — fits all visible tables to the viewport. Also runs automatically after auto-load, set switch, or custom-data load.</Item>
            <Item label="Save / Restore Layout">Export the current canvas state (positions, visible tables, typed values) to a JSON file you can hand off, or import one to restore that arrangement.</Item>
            <Item label="Reset Layout">Wipe local session state and reload — restores the default <code>case_clinical_file</code> arrangement and re-runs auto-load.</Item>
            <Item label="Alt+scroll on a table">Adjusts the maximum stem length of that table's edges (helps untangle dense junctions).</Item>
          </Section>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="font-semibold text-gray-700 uppercase tracking-wide text-[10px] mb-1">
        {title}
      </div>
      <ul className="space-y-1">{children}</ul>
    </div>
  );
}

function Item({ label, children }) {
  return (
    <li>
      <span className="font-medium text-blue-700">{label}.</span>{' '}
      <span className="text-gray-600">{children}</span>
    </li>
  );
}
