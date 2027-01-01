import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import solid from "vite-plugin-solid";
import { baseUrl } from "./catalog.mjs";

const routes = { fr: "analyze/", en: "en/analyze/" };

function analyzerPage(lang, entry, css) {
  const fr = lang === "fr";
  const root = fr ? "../" : "../../";
  const home = "../";
  const title = fr ? "Analyser des fichiers FLAC" : "Analyze FLAC files";
  const description = fr
    ? "Analysez des fichiers FLAC ou ouvrez un rapport JSON dans votre navigateur. Explorez les mesures, le spectrogramme et la forme d’onde."
    : "Analyze FLAC files or open a JSON report in your browser. Explore the measurements, spectrogram and waveform.";
  return `<!doctype html>
<html lang="${lang}"><head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'"/>
<title>${title} — FlacCompagnon</title><meta name="description" content="${description}"/>
<meta name="theme-color" content="#0d0e13"/>
<link rel="canonical" href="${baseUrl}${routes[lang]}"/>
<link rel="alternate" hreflang="fr" href="${baseUrl}${routes.fr}"/>
<link rel="alternate" hreflang="en" href="${baseUrl}${routes.en}"/>
<link rel="alternate" hreflang="x-default" href="${baseUrl}${routes.fr}"/>
<link rel="icon" href="${root}assets/favicon.ico" sizes="any"/>
<link rel="stylesheet" href="${root}${css}"/>
</head><body>
<div id="root" data-locale="${lang}" data-home="${home}"></div>
<noscript><main class="report-page"><h1>${title}</h1>
<p>${fr ? "Activez JavaScript pour analyser vos fichiers dans ce navigateur." : "Enable JavaScript to analyze your files in this browser."}</p>
<a href="${home}">${fr ? "Retour au site" : "Back to the website"}</a></main></noscript>
<script type="module" src="${root}${entry}"></script></body></html>`;
}

export async function publishAnalyzer(root, output) {
  const bundle = await build({
    configFile: false,
    base: "./",
    plugins: [solid()],
    publicDir: false,
    build: {
      outDir: output,
      emptyOutDir: false,
      assetsInlineLimit: 0,
      cssCodeSplit: false,
      rollupOptions: { input: resolve(root, "prototype/wasm/bench.js") },
    },
  });
  const files = bundle.output;
  const entry = files.find((item) => item.type === "chunk" && item.isEntry);
  const css = files.find((item) => item.type === "asset" && item.fileName.endsWith(".css"));
  if (!entry || !css || !files.some((item) => item.fileName.endsWith(".wasm"))) {
    throw new Error(
      "The analyzer build must include its JavaScript, stylesheet and WebAssembly module.",
    );
  }
  for (const [lang, route] of Object.entries(routes)) {
    await mkdir(resolve(output, route), { recursive: true });
    await writeFile(
      resolve(output, route, "index.html"),
      analyzerPage(lang, entry.fileName, css.fileName),
    );
  }
  return Object.values(routes).map((route) => baseUrl + route);
}
