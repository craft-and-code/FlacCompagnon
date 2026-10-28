import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadTypeScript } from "./load-typescript.mjs";
const { isAudioPath } = await loadTypeScript(new URL("../src/format.ts",import.meta.url));
test("drop admits the native WavPack, Musepack, Speex and APE extensions",()=>{
  for(const ext of ["wv","mpc","mp+","mpp","spx","ape"]){
    assert.equal(isAudioPath(`track.${ext}`),true,ext);
    assert.equal(isAudioPath(`track.${ext.toUpperCase()}`),true,ext);
  }
  assert.equal(isAudioPath("cover.jpg"),false);
});
test("drop and native scan agree for every registered extension",()=>{
  const rust=readFileSync(new URL("../core/src/scan.rs",import.meta.url),"utf8");
  const list=rust.match(/SUPPORTED_EXTENSIONS[^=]*=\s*&\[([\s\S]*?)\];/)[1];
  for(const [,ext] of list.matchAll(/"([^"]+)"/g))assert.equal(isAudioPath(`track.${ext}`),true,ext);
});
