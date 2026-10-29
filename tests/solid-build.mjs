import { build } from "esbuild";
import { transformAsync } from "@babel/core";
import solid from "babel-preset-solid";
import ts from "typescript";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";

/** Compile the actual Solid views for SSR assertions or a controlled browser DOM. */
export function buildSolid(options, mode = "ssr") {
  const { plugins = [], ...rest } = options;
  return build({
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    conditions: ["solid", mode === "dom" ? "browser" : "node"],
    loader: { ".css": "empty" },
    ...rest,
    plugins: [
      {
        name: "solid-test-compiler",
        setup(builder) {
          builder.onLoad({ filter: /\.(tsx|jsx)$/ }, async ({ path }) => {
            const source = ts.transpileModule(await readFile(path, "utf8"), {
              compilerOptions: {
                jsx: ts.JsxEmit.Preserve,
                target: ts.ScriptTarget.ESNext,
                module: ts.ModuleKind.ESNext,
              },
            }).outputText;
            const transformed = await transformAsync(source, {
              filename: path,
              configFile: false,
              babelrc: false,
              presets: [[solid, { generate: mode === "ssr" ? "ssr" : "dom", hydratable: false }]],
            });
            return { contents: transformed.code, loader: "js" };
          });
        },
      },
      ...plugins,
    ],
  });
}

export async function loadSolid(contents, options = {}, mode = "ssr") {
  const { outputFiles } = await buildSolid(
    {
      stdin: {
        contents,
        resolveDir: process.cwd(),
        sourcefile: "solid-test-entry.ts",
        loader: "ts",
      },
      ...options,
    },
    mode,
  );
  return importBundle(outputFiles[0].text);
}

export async function importBundle(source) {
  const directory = await mkdtemp(join(tmpdir(), "flac-solid-test-"));
  const file = join(directory, "bundle.mjs");
  await writeFile(file, source);
  return import(pathToFileURL(file).href);
}
