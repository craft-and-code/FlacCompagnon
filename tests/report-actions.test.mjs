import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const actual = await loadSolid(
  'export { createReportActions } from "./src/components/createReportActions"; export { createRoot } from "solid-js";',
  {
    plugins: [
      {
        name: "controlled-report-input",
        setup(builder) {
          builder.onResolve({ filter: /^(?:\.\.\/api|@tauri-apps\/plugin-dialog)$/ }, (args) => ({
            path: args.path,
            namespace: "report-test",
          }));
          builder.onLoad({ filter: /.*/, namespace: "report-test" }, ({ path }) => ({
            loader: "js",
            contents:
              path === "../api"
                ? "export const relocatePaths = (...args) => globalThis.__reportNative.relocatePaths(...args);"
                : "export const open = (...args) => globalThis.__reportNative.open(...args);",
          }));
        },
      },
    ],
  },
  "dom",
);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
function fixture(additionalPaths = [], guardTagDraft = (run) => run()) {
  const calls = [];
  let busy = false;
  const missing = new Set(["/old/song.flac"]);
  let report = { files: ["/old/song.flac", ...additionalPaths].map((path) => ({ path })) };
  const replace = () => {
    report = { files: [{ path: "/old/song.flac" }] };
  };
  let dispose;
  const actions = actual.createRoot((cleanup) => {
    dispose = cleanup;
    return actual.createReportActions({
      analysis: {
        get report() {
          return report;
        },
        reportPath: "/report.json",
        relocateFiles: (moves) => calls.push(["apply", moves]),
        analyze: async (paths) => calls.push(["analyze", paths]),
      },
      busy: () => busy,
      presence: { missing, refresh: () => calls.push(["refresh"]) },
      cache: { invalidate: (paths) => calls.push(["invalidate", paths]) },
      selection: { clearSelection: () => calls.push(["clear"]) },
      toastState: { showToast: (...args) => calls.push(["toast", ...args]) },
      guardTagDraft,
      guardTagRows: (run) => run(),
    });
  });
  return { actions, calls, replace, dispose, missing, startImport: () => (busy = true) };
}
test("a folder picker failure leaves the list intact and tells the user", async () => {
  const f = fixture();
  globalThis.__reportNative = {
    open: async () => { throw new Error("picker unavailable"); },
  };
  try {
    await f.actions.pickFolders();
    assert.deepEqual(f.calls, [["toast", "Unable to open the folder picker. Error: picker unavailable", "error"]]);
  } finally {
    f.dispose();
  }
});

test("the open folder picker owns its choice until dismissal and a replacement report retires it", async () => {
  const chosen = deferred();
  const retired = deferred();
  const dialogs = [chosen, retired];
  let opened = 0;
  const f = fixture();
  globalThis.__reportNative = { open: () => dialogs[opened++].promise };
  try {
    const first = f.actions.pickFolders();
    const second = f.actions.pickFolders();
    assert.equal(opened, 1);
    chosen.resolve("/chosen");
    await Promise.all([first, second]);

    const pending = f.actions.pickFolders();
    assert.equal(opened, 2);
    f.replace();
    retired.resolve("/different-report");
    await pending;
    assert.deepEqual(f.calls, [["analyze", ["/chosen"]]]);
  } finally {
    f.dispose();
  }
});

test("the file picker offers several audio files and the folder picker several folders", async () => {
  const f = fixture();
  const dialogs = [];
  const answers = [["/a.flac", "/b.wav"], ["/one", "/two"], null, []];
  globalThis.__reportNative = {
    open: async (options) => {
      dialogs.push(options);
      return answers[dialogs.length - 1];
    },
  };
  try {
    await f.actions.pickFiles();
    await f.actions.pickFolders();
    await f.actions.pickFiles();
    await f.actions.pickFiles();
    assert.deepEqual(
      dialogs.slice(0, 2).map(({ directory, multiple }) => ({ directory, multiple })),
      [
        { directory: false, multiple: true },
        { directory: true, multiple: true },
      ],
    );
    assert.ok(dialogs[0].filters[0].extensions.includes("flac"));
    assert.equal(dialogs[1].filters, undefined);
    assert.deepEqual(f.calls, [
      ["analyze", ["/a.flac", "/b.wav"]],
      ["analyze", ["/one", "/two"]],
    ]);
  } finally {
    f.dispose();
  }
});

test("a retired report cannot submit a pending relocation dialog", async () => {
  const dialog = deferred();
  const f = fixture();
  globalThis.__reportNative = {
    open: () => dialog.promise,
    relocatePaths: async (...args) => {
      f.calls.push(["lookup", ...args]);
      return [{ from: "/old/song.flac", to: "/new/song.flac" }];
    },
  };
  try {
    const pending = f.actions.relocateMissing();
    f.replace();
    dialog.resolve("/new");
    await pending;
    assert.deepEqual(f.calls, []);
  } finally {
    f.dispose();
  }
});
test("late relocation results and failures cannot change a replacement report", async () => {
  for (const failed of [false, true]) {
    const lookup = deferred();
    const started = deferred();
    const f = fixture();
    globalThis.__reportNative = {
      open: async () => "/new",
      relocatePaths: () => {
        started.resolve();
        return lookup.promise;
      },
    };
    try {
      const pending = f.actions.relocateMissing();
      await started.promise;
      f.replace();
      if (failed) lookup.reject(Error("retired lookup"));
      else lookup.resolve([{ from: "/old/song.flac", to: "/new/song.flac" }]);
      await pending;
      assert.deepEqual(f.calls, []);
    } finally {
      f.dispose();
    }
  }
});
test("disposing the report owner retires its pending relocation", async () => {
  const dialog = deferred();
  const f = fixture();
  globalThis.__reportNative = { open: () => dialog.promise, relocatePaths: async () => [] };
  const pending = f.actions.relocateMissing();
  f.dispose();
  dialog.resolve("/new");
  await pending;
  assert.deepEqual(f.calls, []);
});
test("a current relocation updates its selected report and refreshes its paths", async () => {
  const f = fixture();
  const moves = [{ from: "/old/song.flac", to: "/new/song.flac" }];
  globalThis.__reportNative = { open: async () => "/new", relocatePaths: async () => moves };
  try {
    await f.actions.relocateMissing();
    assert.deepEqual(f.calls.slice(0, 4), [
      ["apply", moves],
      ["clear"],
      ["invalidate", ["/new/song.flac"]],
      ["refresh"],
    ]);
    assert.equal(f.calls[4][0], "toast");
    assert.match(f.calls[4][1], /Relocated all 1 file/);
  } finally {
    f.dispose();
  }
});

test("relocation never repoints a missing row at another row's path", async () => {
  const destination = "/new/song.flac";
  const f = fixture([destination]);
  globalThis.__reportNative = {
    open: async () => "/new",
    relocatePaths: async () => [{ from: "/old/song.flac", to: destination }],
  };
  try {
    await f.actions.relocateMissing();
    assert.deepEqual(f.calls, [["toast", "No unambiguous matches under that folder.", "error"]]);
  } finally {
    f.dispose();
  }
});

test("relocation waiting on a tag draft cannot update a replacement report", async () => {
  let confirm;
  const f = fixture([], (run) => {
    confirm = run;
  });
  globalThis.__reportNative = {
    open: async () => "/new",
    relocatePaths: async () => [{ from: "/old/song.flac", to: "/new/song.flac" }],
  };
  try {
    await f.actions.relocateMissing();
    assert.deepEqual(f.calls, []);
    f.replace();
    confirm();
    assert.deepEqual(f.calls, []);
  } finally {
    f.dispose();
  }
});

test("only the latest relocation dialog can change an unchanged report", async () => {
  const dialogs = [deferred(), deferred()];
  const f = fixture();
  let opened = 0;
  const roots = [];
  globalThis.__reportNative = {
    open: () => dialogs[opened++].promise,
    relocatePaths: async (_missing, root) => {
      roots.push(root);
      return [{ from: "/old/song.flac", to: root + "/song.flac" }];
    },
  };
  try {
    const first = f.actions.relocateMissing();
    const second = f.actions.relocateMissing();
    dialogs[0].resolve("/retired");
    await first;
    assert.deepEqual(roots, []);
    dialogs[1].resolve("/chosen");
    await second;
    assert.deepEqual(roots, ["/chosen"]);
    assert.equal(f.calls.filter(([kind]) => kind === "apply").length, 1);
  } finally {
    f.dispose();
  }
});
test("a current dialog failure is reported without changing its report", async () => {
  const f = fixture();
  globalThis.__reportNative = {
    open: async () => {
      throw Error("dialog unavailable");
    },
  };
  try {
    await f.actions.relocateMissing();
    assert.deepEqual(f.calls, [["toast", "Error: dialog unavailable", "error"]]);
  } finally {
    f.dispose();
  }
});

test("relocation rechecks presence after an unsaved tag confirmation", async () => {
  let confirm;
  const f = fixture([], (run) => (confirm = run));
  globalThis.__reportNative = {
    open: async () => "/new",
    relocatePaths: async () => [{ from: "/old/song.flac", to: "/new/song.flac" }],
  };
  try {
    await f.actions.relocateMissing();
    assert.ok(confirm);
    f.missing.clear();
    confirm();
    assert.equal(f.calls.some(([kind]) => kind === "apply"), false);
  } finally {
    f.dispose();
  }
});

test("a relocation lookup cannot change the listing while a new import owns it", async () => {
  const started = deferred();
  const lookup = deferred();
  const f = fixture();
  globalThis.__reportNative = {
    open: async () => "/new",
    relocatePaths: () => {
      started.resolve();
      return lookup.promise;
    },
  };
  try {
    const pending = f.actions.relocateMissing();
    await started.promise;
    f.startImport();
    lookup.resolve([{ from: "/old/song.flac", to: "/new/song.flac" }]);
    await pending;
    assert.deepEqual(f.calls, []);
  } finally {
    f.dispose();
  }
});
