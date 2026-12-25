import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { helpTopicOf, HELP_TOPICS, COLUMN_HELP, ALL_COLUMNS } = await loadSolid(
  `export { helpTopicOf, HELP_TOPICS } from "./src/components/helpTopics";
   export { COLUMN_HELP } from "./src/components/columnHelp";
   export { ALL_COLUMNS } from "./src/components/resultColumns";`,
);

test("every Help menu item opens a topic of the Help window", () => {
  const menu = readFileSync(new URL("../src-tauri/src/menu.rs", import.meta.url), "utf8");
  const ids = [...new Set(menu.match(/"help_[a-z]+"/g).map((id) => id.slice(1, -1)))];
  assert.deepEqual(
    ids.map(helpTopicOf),
    HELP_TOPICS.map((t) => t.id),
  );
  assert.equal(helpTopicOf("export_csv"), null);
  assert.equal(helpTopicOf("help_missing"), null);
});

test("the Help window describes every column the table can show", () => {
  for (const column of ALL_COLUMNS)
    assert.ok(COLUMN_HELP[column.key]?.length > 5, `${column.key} needs a description`);
});

test("the columns topic explains the terms its descriptions rely on", () => {
  const terms = HELP_TOPICS.find((topic) => topic.id === "columns").entries.map((e) => e.term);
  for (const term of ["Float", "dB and dBFS", "LUFS and LU", "Correlation"])
    assert.ok(terms.includes(term), `${term} needs an explanation`);
});
