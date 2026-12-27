# Website source

`site/` contains the homepage template, styles, scripts and visual assets. It
is not a complete static site by itself: the documentation pages are generated
from `docs/` and `docs/fr/` into `dist-site/`.

Do not open `site/index.html` with `file://`. Build it and use the local web
server instead:

```sh
npm ci
npm run build:site
npm run preview:site
```

Then open <http://localhost:4174/> for French or
<http://localhost:4174/en/> for English. The preview server serves the
generated `dist-site/` directory, including the two localized landing pages,
the bilingual Docs navigation and every analysis guide.

`npm run build:site` also validates every generated local link, fragment,
language counterpart, SEO metadata and documented CLI option. `dist-site/` is
a generated, ignored directory; edit the sources in `site/`, `docs/`,
`docs/fr/` and `scripts/site/` instead.

## Installer downloads

The Site workflow reads the latest public stable GitHub release at build time.
The homepages link directly to the uploaded desktop installers and offer a
platform selector. If the browser cannot select an installer, the main button
opens the download section. Without release metadata, the platform links open
GitHub Releases. The website itself makes no runtime GitHub API requests.
The same build publishes `assets/release-badge.svg` for the README.

To preview the current installer links locally, run:

```sh
gh api repos/craft-and-code/FlacCompagnon/releases/latest > /tmp/flaccompagnon-release.json
FLACCOMPAGNON_SITE_RELEASE=/tmp/flaccompagnon-release.json npm run build:site
```

The monochrome Apple and Linux pictograms come from [Simple Icons](https://github.com/simple-icons/simple-icons/tree/bdb4f106a53f2468024038146b41b590200caa87/icons) (CC0 project). Platform names and marks identify the respective installers.

## Local report reader and signal inspection

Open <http://localhost:4174/report.html> (French) or
<http://localhost:4174/en/report.html> (English), also linked from the homepage.
Drop one FlacCompagnon JSON report into the large drop zone, or activate the
zone with a mouse or keyboard to choose a local file. The selected track shows
the app's quality and detection badges and the FLAC verification shield when
the JSON contains that result. **Full analysis results → Source & integrity**
shows the FLAC verification status and the copy controls for available file
fingerprints. Both views provide supplementary measurements and the original
track JSON. Advanced adds signal inspection when the matching audio is open.
Album tracks stay in report order. A rejected replacement keeps the current report.

The reader supports the version-1 envelope, legacy album reports and individual
track reports, with Phémios's validation limits (16 MiB and 2,000 tracks).
Opening a report alone never opens its paths. To place its findings on a
signal, choose the original recording. The reader matches the filename, byte
count and file CRC32. For legacy reports without a fingerprint, clear the
report before inspecting audio alone. Audio-only mode calculates the spectrum,
waveform, peak estimates and clipping locations. Codec evidence, loudness,
phase and timed discontinuities need a report from FlacCompagnon.

Choose **Link report** above the graph to associate the app's JSON with an
open recording. The advanced view now puts the verdict and key readings
first. Expand **Full analysis results** to read the complete report.
When the JSON includes an album loudness measurement, **Additional measurements**
shows it for every track covered by that measurement.

The browser decodes mono or stereo FLAC and PCM WAV at the source rate
(8–192 kHz, up to 384 MiB and 90 million samples total). Decoder availability
depends on the browser. The preview uses 768 time windows per visible interval
and averages power for the frequency profile. The native streaming renderer
remains the reference for high-resolution exports. At most 256 clip locations
are kept for navigation. The full count remains available.

Open folder, where supported, lets the reader find the newest matching PNG
in the sibling `spectrograms/` directory. A plain `<track>.png` has no verified
identity and is offered for preview only. Save view explicitly writes a new
numbered PNG. It includes readable annotations and a versioned PNG text chunk
with settings, notes, selection and the audio file SHA-256. A version can be
resumed only against the matching audio. Opening an individual file instead
keeps versions in memory. Use the PNG link to keep a copy and Versions → Open
a PNG to restore it. Download before replacing the audio, clearing or leaving.

No report, audio file, path or result is uploaded or persisted in browser storage.
The dedicated page loads only self-hosted static assets and sets
`connect-src 'none'` and `form-action 'none'`; it has no analytics or API calls.

`site/vendor/phemios-analysis/` contains the renderer exported from Phémios and
used by its Storybook stories, with provenance and licenses. It includes its
runtime; the website does not need Storybook, a CDN or a sibling checkout to
build. Refresh instructions are in that directory's README.

The website build compiles `site/reader/` as an independent Solid entry. It
shares `src/inspection/`, the palette identifiers and the checked Phémios UI
snapshot with the workspace. Its file picker, permission and PNG handling stay
in the website host. The Tauri application has no dependency on that host.

Run `npm run test:site` for report admission, geometry, controls, signal and
version checks. In a browser, check both languages. Import an album, select a
track and expand its measurements. Try invalid JSON and verify the previous
report survives. Attach the matching audio. Zoom, then drag the overview frame
from an off-centre point and move it with the arrow keys. Add a marker and an
area, change the palette, save twice, restore a version and remove a note.
