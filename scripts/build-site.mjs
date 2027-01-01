import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import solid from "vite-plugin-solid";
import { pages, baseUrl } from "./site/catalog.mjs";
import { renderMarkdown } from "./site/markdown.mjs";
import { guidePage, articleList } from "./site/template.mjs";
import { DICT } from "../site/copy.js";
import { reportPage } from "./site/report-page.mjs";
import { releaseBadge, renderDownloads } from "./site/downloads.mjs";
import { publishAnalyzer } from "./site/analyzer.mjs";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist-site");
const includeAnalyzer = process.env.FLACCOMPAGNON_SITE_ANALYZER === "1";
await rm(output, { recursive: true, force: true });
await cp(resolve(root, "site"), output, {
  recursive: true,
  filter: (source) => source !== resolve(root, "site/reader") && !source.endsWith(".d.ts"),
});
await cp(resolve(root, "docs/research"), resolve(output, "docs/research"), {
  recursive: true,
});
// The landing pages stay static. Relative worker URLs work under GitHub Pages'
// project prefix for both the report reader and the FLAC analyzer.
await build({
  configFile: false,
  base: "./",
  plugins: [solid()],
  publicDir: false,
  build: {
    outDir: output,
    emptyOutDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(root, "site/reader/inspection.tsx"),
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "inspection.js", assetFileNames: "[name][extname]" },
    },
  },
});
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const escapeText = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function homeLanguageLinks(language) {
  const isFrench = language === "fr";
  return `<nav class="lang" aria-label="${isFrench ? "Langue" : "Language"}">
    <a href="${isFrench ? "en/" : "./"}" lang="en" hreflang="en"${isFrench ? "" : ' aria-current="page"'} aria-label="English">EN</a>
    <a href="${isFrench ? "./" : "../"}" lang="fr" hreflang="fr"${isFrench ? ' aria-current="page"' : ""} aria-label="Français">FR</a>
  </nav>`;
}

function localizeHome(source, language) {
  const fr = language === "fr";
  const analyzerLabel = fr ? "Essayez" : "Try it";
  let home = source
    .replace("<!-- HOME_LANGUAGES -->", homeLanguageLinks(language))
    .replace(
      "<!-- ANALYZER_NAV -->",
      includeAnalyzer ? `<a class="btn btn-outline nav-try" href="analyze/">${analyzerLabel}</a>` : "",
    )
    .replace(
      "<!-- ANALYZER_BUTTON -->",
      includeAnalyzer
        ? `<a class="btn btn-outline" href="analyze/">${analyzerLabel}</a>`
        : "",
    )
    .replace(
      "<!-- ANALYZER_LINK -->",
      includeAnalyzer
        ? `<p class="lead"><a href="analyze/">${fr ? "Analysez des FLAC ou ouvrez un rapport JSON dans le navigateur →" : "Analyze FLAC files or open a JSON report in your browser →"}</a></p>`
        : `<p class="lead"><a href="report.html">${fr ? "Ouvrez un rapport JSON ou examinez une piste audio →" : "Open a JSON report or inspect an audio track →"}</a></p>`,
    )
    .replace("<!-- ANALYSIS_DIRECTORY -->", articleList(language, true));
  home = home.replace(
    /<([a-z][a-z0-9]*)\b([^>]*\bdata-i18n(-html)?="([^"]+)"[^>]*)>[\s\S]*?<\/\1\s*>/g,
    (match, tag, attrs, markup, key) => {
      const value = DICT[language][key];
      if (value == null) return match;
      const content = markup ? value : escapeText(value);
      return `<${tag}${attrs}>${content}</${tag}>`;
    },
  );
  return home.replace(
    /<([a-z][a-z0-9]*)\b([^>]*\bdata-fr="([^"]*)"[^>]*\bdata-en="([^"]*)"[^>]*)>[\s\S]*?<\/\1\s*>/g,
    (match, tag, attrs, french, english) =>
      `<${tag}${attrs}>${language === "fr" ? french : english}</${tag}>`,
  );
}

function englishHome(source) {
  return source
    .replace('<html lang="fr">', '<html lang="en">')
    .replace(
      "FlacCompagnon — Vérifiez vos fichiers FLAC et détectez les faux lossless",
      "FlacCompagnon — Verify FLAC files and detect fake lossless audio",
    )
    .replace(
      "Analysez vos fichiers FLAC avec FlacCompagnon, une application gratuite. Détectez les faux lossless, affichez le spectrogramme et vérifiez la signature MD5.",
      "Analyze FLAC files with FlacCompagnon, a free app. Detect fake lossless audio, view spectrograms and verify embedded FLAC MD5 signatures.",
    )
    .replaceAll(
      "FlacCompagnon — Vérifiez vos fichiers FLAC",
      "FlacCompagnon — Verify your FLAC files",
    )
    .replace(
      "Détectez les faux lossless, analysez le loudness, la phase stéréo, la dynamique et l’intégrité de votre bibliothèque musicale.",
      "Detect fake lossless files and analyze the loudness, stereo phase, dynamics and integrity of your music library.",
    )
    .replace(
      "Détectez les faux lossless et analysez l’authenticité de votre bibliothèque musicale.",
      "Detect fake lossless files and analyze the authenticity of your music library.",
    )
    .replaceAll(
      "FlacCompagnon, outil d’analyse de fichiers audio",
      "FlacCompagnon audio analysis tool",
    )
    .replace(
      '<link rel="canonical" href="https://craft-and-code.github.io/FlacCompagnon/" />',
      '<link rel="canonical" href="https://craft-and-code.github.io/FlacCompagnon/en/" />',
    )
    .replace(
      '<meta property="og:url" content="https://craft-and-code.github.io/FlacCompagnon/" />',
      '<meta property="og:url" content="https://craft-and-code.github.io/FlacCompagnon/en/" />',
    )
    .replace(
      '"url": "https://craft-and-code.github.io/FlacCompagnon/"',
      '"url": "https://craft-and-code.github.io/FlacCompagnon/en/"',
    )
    .replace(
      "Analyse des fichiers FLAC, détection des faux lossless, spectrogrammes, vérification MD5 et édition de tags. Application native et outil en ligne de commande.",
      "FLAC analysis, fake lossless detection, spectrograms, MD5 verification and tag editing. Native app and command-line tool.",
    )
    .replace(
      '<meta property="og:locale" content="fr_FR" />',
      '<meta property="og:locale" content="en_US" />',
    )
    .replace(
      '<meta property="og:locale:alternate" content="en_US" />',
      '<meta property="og:locale:alternate" content="fr_FR" />',
    )
    .replace(
      "Détection de faux lossless, upscaling, upsampling et transcodage ; loudness LUFS ; phase et balance stéréo ; dynamique, clipping et true peak ; vérification MD5 FLAC ; CLI ; export JSON.",
      "Fake-lossless, upscaling, upsampling and transcoding detection; LUFS loudness; stereo phase and balance; dynamics, clipping and true peak; FLAC MD5 verification; CLI; JSON export.",
    )
    .replace(/((?:href|src)=")(assets\/|styles\.css|directory\.css|home\.css|app\.js)/g, "$1../$2")
    .replaceAll('href="docs/fr/', 'href="../docs/en/');
}

const homeSource = await readFile(resolve(output, "index.html"), "utf8");
const releaseFile = process.env.FLACCOMPAGNON_SITE_RELEASE;
const release = releaseFile ? JSON.parse(await readFile(releaseFile, "utf8")) : undefined;
await writeFile(resolve(output, "assets/release-badge.svg"), releaseBadge(release));
const frenchHome = renderDownloads(localizeHome(homeSource, "fr"), "fr", release).replace(
  /"softwareVersion": "[^"]+"/,
  `"softwareVersion": "${pkg.version}"`,
);
const englishLocalizedHome = renderDownloads(localizeHome(homeSource, "en"), "en", release).replace(
  /"softwareVersion": "[^"]+"/,
  `"softwareVersion": "${pkg.version}"`,
);
await writeFile(resolve(output, "index.html"), frenchHome);
await mkdir(resolve(output, "en"), { recursive: true });
await writeFile(resolve(output, "en", "index.html"), englishHome(englishLocalizedHome));
await writeFile(resolve(output, "report.html"), reportPage("fr"));
await writeFile(resolve(output, "en", "report.html"), reportPage("en"));
const urls = [baseUrl, `${baseUrl}en/`, `${baseUrl}report.html`, `${baseUrl}en/report.html`];
if (includeAnalyzer) urls.push(...(await publishAnalyzer(root, output)));
for (const lang of ["fr", "en"]) {
  const dir = resolve(output, "docs", lang);
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, "index.html"), guidePage({ slug: "index" }, lang));
  urls.push(`${baseUrl}docs/${lang}/index.html`);
  for (const page of pages) {
    const source = await readFile(
      resolve(root, "docs", ...(lang === "fr" ? ["fr"] : []), `${page.slug}.md`),
      "utf8",
    );
    await writeFile(
      resolve(dir, `${page.slug}.html`),
      guidePage(page, lang, renderMarkdown(source, lang)),
    );
    urls.push(`${baseUrl}docs/${lang}/${page.slug}.html`);
  }
}
await writeFile(
  resolve(output, "docs", "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Documentation language selection — FlacCompagnon</title><meta name="robots" content="noindex,follow"/><link rel="stylesheet" href="../styles.css"/></head><body><main class="section"><h1>FlacCompagnon · Documentation</h1><p class="lead"><a class="btn btn-outline" href="fr/user-guide.html" lang="fr">Français →</a> <a class="btn btn-outline" href="en/user-guide.html" lang="en">English →</a></p></main></body></html>`,
);
await writeFile(
  resolve(output, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((url) => `<url><loc>${url}</loc></url>`).join("")}</urlset>\n`,
);
console.log(
  `Built French and English landing pages and ${pages.length + 1} documentation pages in each language → dist-site/`,
);
