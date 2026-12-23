# Frontend regressions

Run `npm test` for the complete JavaScript regression suite (frontend and site).
It includes search, table windowing, analysis cells, detection labels, stereo
labels and asynchronous state. `npm run test:search` and `npm run test:table`
remain available for focused checks.

Native menu and keyboard routing tests verify that the toolbar's unavailable
state also prevents Reset, exports and table shortcuts during backend tasks,
while preserving keyboard ownership for text fields and modal dialogs.

The asynchronous state tests control the completion order of backend reads.
They cover stale tag/cover responses after save, reset or removal; completed
saves that must not refetch removed rows; initial prefetch after import; overlapping
filesystem checks; delayed playback/lookup responses; edits made during a save;
cover drops across selection changes; storage failures; and duplicate column
preferences. They use the production state controllers without
an audio device, network access or a Tauri runtime.

Discogs credential regressions cover startup migration, concurrent operations,
locked stores, blocked browser cleanup, retries, secret-free lookup payloads
and drafts edited during a save. MusicBrainz requests are tested independently
of credential readiness. A permission inventory checks the Tauri grants
against the frontend APIs, including native drop listeners and window lifecycle.
These tests use controlled backends; they do not replace native desktop checks.

Run `node tests/benchmark-row-reorder.mjs` from the repository root to compare
the pre-audit row reorder logic with the production helpers. The synthetic
case has 10,000 paths, 5,000 selected paths, one warmup and ten measured
iterations. It checks that both versions produce the same order and reports
their mean durations. One local run measured 201.8 ms before and 0.79 ms after
replacing repeated array membership scans with sets. These numbers describe
the reorder logic alone; they exclude Solid rendering, native drag events,
audio reads and IPC, and do not predict desktop interaction latency.

For browser performance and interaction checks, run
`node tests/build-table-performance.mjs`, then serve the printed temporary
directory with a local HTTP server. Open `/?count=10000` on that server.
This fixture bundles the actual production search control and results table,
using synthetic files without reading audio or invoking the Tauri backend.

- Search for `Zakk Wylde`, then clear with the cross. All 10,000 results must
  return; only the viewport plus a small buffer should have mounted rows.
  The timing includes input/pointer handling and two animation frames, so it
  is an approximate interaction-to-paint measurement, not a CPU benchmark.
- Jump to the last row, search for a nonexistent name, then clear. The table
  must return to the top with real rows, without a blank scrolled region.
- Check File sorting, Select all (including offscreen files), and normal
  scrolling to the final error row.
- Click a selected filename again after half a second to rename it. Scroll
  away while editing: the editor must remain mounted with its draft intact.
- Open `/?count=150&renameLayout&width=1680`, then repeat with
  `width=950&sidebar`. Scroll the results and click a selected filename to
  edit it. The fixture must report `Rename layout stable`. The input and
  extension should be vertically centred and Escape should leave the row in
  place.
- Check drag reordering in natural order and column visibility/reordering.

Toolbar wrapping regression (issue #2): open `/?count=2&width=1680&extraTools`,
then repeat with `width=1152` and `width=950`. The fixture constrains the app
width, including its normal side padding; `extraTools` enables both optional
toolbar commands. At 1680px the geometry check must report `one row; all controls
visible`, with the search at its preferred 272px width. At 1152px it must still
report one row, with a narrower search. At 950px the commands may wrap, with
all controls still visible and no horizontal overflow. Button padding and
height must retain the shared `.btn` styles at every width.
Check the search input and clear button. The Phémios palette is fixed, including
when the OS or an old stored preference requests light mode. At widths below
the desktop minimum, actions may wrap without hiding commands.

`solid-ui.test.mjs` mounts the real App and virtual table with Solid's browser
runtime and a controlled DOM/native bridge. It covers import/report routing,
conversion and artwork drop targets, tag saves and discard confirmation,
subscription cleanup and a persistent rename editor among 10,000 paths.
`playback.test.mjs` also uses real Solid owners and signals; it retains all
native event/acknowledgement, cancellation, DoP and retained-gain scenarios.
These controlled checks do not establish OS file-drop or physical audio acceptance.

Native file drops and audio playback require the desktop app; the fixture
intentionally does not simulate their backend.
