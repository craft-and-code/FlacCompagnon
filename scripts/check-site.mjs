// Validate the complete generated site, including GitHub Pages subpath links.
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { resolve, relative, dirname } from "node:path";
import { externalDocumentationPrefixes, pages } from "./site/catalog.mjs";

const output = resolve(import.meta.dirname, "../dist-site");
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((e) => (e.isDirectory() ? walk(resolve(dir, e.name)) : resolve(dir, e.name))),
    )
  ).flat();
}
const files = await walk(output);
const html = new Map(
  await Promise.all(
    files.filter((f) => f.endsWith(".html")).map(async (f) => [f, await readFile(f, "utf8")]),
  ),
);
const errors = [];
let linkCount = 0;
const homepage = html.get(resolve(output, "index.html"));
assert.ok(homepage, "Missing homepage");
for (const markup of [
  '<meta name="robots" content="index, follow"',
  '<meta property="og:image:alt"',
  '<meta name="twitter:image:alt"',
  '"@type": "SoftwareApplication"',
]) {
  assert.ok(homepage.includes(markup), `Homepage misses ${markup}`);
}
const englishHomepage = html.get(resolve(output, "en/index.html"));
assert.ok(englishHomepage, "Missing English homepage");
for (const home of [homepage, englishHomepage]) {
  const menu = home.match(/<nav class="nav-links"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(menu, "Missing section navigation");
  assert.deepEqual(
    [...menu.matchAll(/href="([^"]+)"/g)].map(([, href]) => href),
    ["#detections", "#integrite", "#spectrogrammes", "#tags", "#cli"],
  );
}
if (process.env.FLACCOMPAGNON_SITE_ANALYZER === "1") {
  for (const [prefix, lang, home, label] of [
    ["", "fr", homepage, "Essayez"],
    ["en/", "en", englishHomepage, "Try it"],
  ]) {
    const analyzer = html.get(resolve(output, prefix, "analyze/index.html"));
    assert.ok(analyzer, `Missing ${lang} FLAC analyzer`);
    assert.ok(analyzer.includes(`data-locale="${lang}"`), `Wrong analyzer locale: ${lang}`);
    const actions = home.match(/<div class="nav-right">([\s\S]*?)<\/div>/)?.[1];
    assert.ok(
      actions?.includes(`class="btn btn-outline nav-try" href="analyze/">${label}</a>`),
      `Missing analyzer action in the ${lang} header`,
    );
    const links = [...home.matchAll(/<a\b[^>]*href="analyze\/"[^>]*>([^<]+)<\/a>/g)];
    assert.equal(
      links.filter(([, text]) => text === label).length,
      2,
      `Missing analyzer link from ${lang} navigation or homepage button`,
    );
  }
  assert.ok(files.some((file) => file.endsWith(".wasm")), "Missing analyzer WebAssembly module");
}
for (const markup of [
  '<html lang="en">',
  '<link rel="canonical" href="https://craft-and-code.github.io/FlacCompagnon/en/"',
  'href="../docs/en/user-guide.html"',
  'src="../app.js"',
]) {
  assert.ok(englishHomepage.includes(markup), `English homepage misses ${markup}`);
}
const canonicalPages = new Map();
for (const [file, source] of html) {
  const canonical = source.match(/<link\s+rel="canonical"\s+href="([^"]+)"/)?.[1];
  if (canonical) {
    assert.ok(!canonicalPages.has(canonical), `Duplicate canonical URL: ${canonical}`);
    canonicalPages.set(canonical, {
      locale: source.match(/<html\s+lang="([^"]+)"/)?.[1],
      alternates: new Map(
        [...source.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]+)"\s+href="([^"]+)"/g)]
          .map(([, locale, href]) => [locale, href]),
      ),
    });
  } else {
    assert.match(source, /<meta name="robots" content="noindex,follow"/, `Missing canonical URL: ${file}`);
  }
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  if (new Set(ids).size !== ids.length) errors.push(`${relative(output, file)}: duplicate IDs`);
  if ([...source.matchAll(/<h1(?:\s|>)/g)].length !== 1)
    errors.push(`${relative(output, file)}: expected one h1`);
  for (const href of externalDocumentationPrefixes) {
    for (const anchor of source.matchAll(/<a\b[^>]*>/g)) {
      if (
        anchor[0].includes(`href="${href}"`) &&
        !/target="_blank"\s+rel="noopener"/.test(anchor[0])
      ) {
        errors.push(`${relative(output, file)}: ${href} must open in a new tab`);
      }
    }
  }
  for (const match of source.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const url = match[1];
    if (/^(?:[a-z]+:|\/\/)/i.test(url)) continue;
    linkCount++;
    const [path, fragment] = url.split("#");
    let target = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
    if (relative(output, target).startsWith("..")) {
      errors.push(`${file}: link escapes site: ${url}`);
      continue;
    }
    try {
      if ((await stat(target)).isDirectory()) target = resolve(target, "index.html");
      await stat(target);
      if (
        fragment &&
        html.has(target) &&
        !html.get(target).includes(`id="${decodeURIComponent(fragment)}"`)
      ) {
        errors.push(`${relative(output, file)}: missing anchor ${url}`);
      }
    } catch {
      errors.push(`${relative(output, file)}: missing file ${url}`);
    }
  }
}
const sitemap = await readFile(resolve(output, "sitemap.xml"), "utf8");
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
assert.deepEqual(sitemapUrls.sort(), [...canonicalPages.keys()].sort(), "Sitemap and canonical URLs differ");
for (const [url, page] of canonicalPages) {
  assert.equal(page.alternates.get(page.locale), url, `Missing self-reference: ${url}`);
  for (const locale of ["fr", "en"]) {
    const alternate = canonicalPages.get(page.alternates.get(locale));
    assert.equal(alternate?.locale, locale, `Invalid ${locale} alternate: ${url}`);
    assert.equal(alternate.alternates.get(page.locale), url, `Missing reciprocal ${locale} link: ${url}`);
  }
}
for (const lang of ["fr", "en"]) {
  for (const page of pages) {
    const source = html.get(resolve(output, `docs/${lang}/${page.slug}.html`));
    assert.ok(source, `Missing ${lang} page: ${page.slug}`);
    assert.ok(source.includes(`<html lang="${lang}">`));
    assert.ok(
      source.includes(`../${lang === "fr" ? "en" : "fr"}/${page.slug}.html`),
      "Missing language counterpart",
    );
    assert.ok(source.includes("Rustdoc"), "Missing API link");
    for (const markup of [
      '<meta name="robots" content="index,follow"',
      '<meta property="og:url"',
      '<meta name="twitter:card" content="summary_large_image"',
      '"@type":"BreadcrumbList"',
    ]) {
      assert.ok(source.includes(markup), `${lang}/${page.slug} misses ${markup}`);
    }
    const [schema] = [
      ...source.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g),
    ];
    assert.ok(schema, `${lang}/${page.slug} misses structured data`);
    const breadcrumb = JSON.parse(schema[1]);
    assert.equal(breadcrumb["@type"], "BreadcrumbList");
    assert.equal(
      breadcrumb.itemListElement.at(-1).name,
      page.slug === "index" ? "Documentation" : page.title[lang],
    );
  }
}
// Keep the published option table in sync with the actual command parser.
const cliSource = await readFile(resolve(import.meta.dirname, "../core/src/selection/mod.rs"), "utf8");
const analysisList = cliSource.match(/const ANALYSES:.*?= &\[([\s\S]*?)\];/);
assert.ok(analysisList, "Cannot find the analysis list in core/src/selection/mod.rs");
const analysisNames = [...analysisList[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
assert.ok(analysisNames.length, "The CLI analysis list is empty");
for (const lang of ["fr", "en"]) {
  const guide = html.get(resolve(output, `docs/${lang}/cli.html`));
  for (const name of analysisNames)
    assert.ok(guide.includes(`<code>${name}</code>`), `CLI guide misses ${name}`);
}
assert.equal(errors.length, 0, errors.join("\n"));
console.log(
  `Checked ${html.size} HTML pages, ${linkCount} local links and the bilingual sitemap; both CLI option lists match the parser.`,
);
