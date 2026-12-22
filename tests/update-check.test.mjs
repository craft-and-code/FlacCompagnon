import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { useUpdateCheck, createRoot, backend } = await loadSolid(
  `export { useUpdateCheck } from "./src/components/useUpdateCheck";
   export { createRoot } from "solid-js";
   export { backend } from "@tauri-apps/api/core";`,
  {
    plugins: [
      {
        name: "update-backend",
        setup(builder) {
          builder.onResolve({ filter: /^@tauri-apps\/api\/core$/ }, ({ path }) => ({
            path,
            namespace: "update-backend",
          }));
          builder.onLoad({ filter: /.*/, namespace: "update-backend" }, () => ({
            contents: `
            export const backend = {};
            export const invoke = async (command, args) => backend[command](args);
            export class Channel { constructor(send) { this.send = send; } }
          `,
            loader: "js",
          }));
        },
      },
    ],
  },
);

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} },
});

const update = { current: "1.0.0", latest: "1.1.0", newer: true, asset: { size: 12 } };
const hook = () => createRoot(useUpdateCheck);

test("closing the updater during a check does not reopen it when the check returns", async () => {
  const { promise, resolve } = Promise.withResolvers();
  backend.check_for_updates = () => promise;
  const updater = hook();
  const checking = updater.check();
  updater.close();
  resolve(update);
  await checking;
  assert.equal(updater.state().step, "closed");
});

test("a delayed startup check does not reopen the manually dismissed updater", async () => {
  const { promise, resolve } = Promise.withResolvers();
  backend.check_for_updates = () => promise;
  const updater = hook();
  updater.setAtStartup(true);
  const started = updater.checkQuietly();
  backend.check_for_updates = () => update;
  await updater.check();
  updater.close();
  resolve(update);
  await started;
  assert.equal(updater.state().step, "closed");
});

test("an older download does not overwrite the next update window", async () => {
  const { promise, resolve } = Promise.withResolvers();
  let previousProgress;
  backend.check_for_updates = () => update;
  backend.download_update = ({ onProgress }) => {
    previousProgress = onProgress.send;
    return promise;
  };
  const updater = hook();
  await updater.check();
  const download = updater.download();
  updater.close();
  await updater.check();
  previousProgress({ received: 12, total: 12 });
  resolve("/Downloads/FlacCompagnon.dmg");
  await download;
  assert.equal(updater.state().step, "result");
});


test("the download request identifies the release shown in the update window", async () => {
  let requested;
  backend.check_for_updates = () => update;
  backend.download_update = ({ version }) => {
    requested = version;
    return "/Downloads/FlacCompagnon.dmg";
  };
  const updater = hook();
  await updater.check();
  await updater.download();
  assert.equal(requested, update.latest);
  assert.equal(updater.state().step, "downloaded");
});
