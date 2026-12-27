const releases = "https://github.com/craft-and-code/FlacCompagnon/releases";
const latest = releases + "/latest";
const platforms = [
  {
    id: "macos",
    name: "macOS",
    architecture: "Apple Silicon",
    file: "macOS-AppleSilicon.dmg",
    format: ".dmg",
  },
  { id: "windows", name: "Windows", architecture: "x64", file: "Windows-x64.msi", format: ".msi" },
  {
    id: "linux",
    name: "Linux",
    architecture: "x86_64",
    file: "x86_64.AppImage",
    format: ".AppImage",
  },
];

function stableReleaseTag(release) {
  const tag = release?.tag_name;
  return typeof tag === "string" &&
    /^v\d+\.\d+\.\d+$/.test(tag) &&
    release.draft === false &&
    release.prerelease === false
    ? tag
    : undefined;
}

/** Match only uploaded desktop installers in the latest stable release. */
export function installerLinks(release) {
  const tag = stableReleaseTag(release);
  if (!tag || !Array.isArray(release.assets)) return {};

  const files = new Set(
    release.assets.filter((asset) => asset?.state === "uploaded").map((asset) => asset.name),
  );
  const link = (suffix) => {
    const name = `FlacCompagnon-App_${tag.slice(1)}_${suffix}`;
    return files.has(name) ? `${releases}/download/${tag}/${name}` : undefined;
  };
  return Object.fromEntries(
    [
      ...platforms.map(({ id, file }) => [id, link(file)]),
      ["deb", link("Linux-x86_64.deb")],
      ["rpm", link("Linux-x86_64.rpm")],
    ].filter(([, url]) => url),
  );
}

/** Publish the README badge alongside the site's links to the same release. */
export function releaseBadge(release) {
  const version = stableReleaseTag(release) ?? "latest release";
  const labelWidth = 62;
  const valueWidth = version.length * 7 + 12;
  const width = labelWidth + valueWidth;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="download: ${version}">
  <title>download: ${version}</title>
  <clipPath id="frame"><rect width="${width}" height="20" rx="3"/></clipPath>
  <g clip-path="url(#frame)">
    <path fill="#414655" d="M0 0h${labelWidth}v20H0z"/>
    <path fill="#3ecf8e" d="M${labelWidth} 0h${valueWidth}v20H${labelWidth}z"/>
  </g>
  <g font-family="Verdana, sans-serif" font-size="11" text-anchor="middle">
    <text fill="#fff" x="${labelWidth / 2}" y="14">download</text>
    <text fill="#0d0e13" x="${labelWidth + valueWidth / 2}" y="14">${version}</text>
  </g>
</svg>\n`;
}

/** Both buttons and the download section use the same release metadata. */
export function renderDownloads(source, language, release) {
  const french = language === "fr";
  const download = french ? "Télécharger" : "Download";
  const choose = french ? "Choisir un système" : "Choose an operating system";
  const all = french ? "Toutes les versions sur GitHub" : "All releases on GitHub";
  const forPlatform = (platform) =>
    `${download} ${french ? "pour" : "for"} ${platform.name} · ${platform.architecture}`;
  const links = installerLinks(release);
  const icon = ({ id }) =>
    `<img class="download-os-icon" src="assets/download-${id}.svg" alt="" width="16" height="16"/>`;
  const option = (
    platform,
  ) => `<a href="${links[platform.id] ?? latest}"${links[platform.id] ? ` data-installer="${platform.id}" aria-label="${forPlatform(platform)}"` : ""}>
    ${icon(platform)}
    <span>${platform.name}<small>${platform.architecture} · ${platform.format}</small></span>
  </a>`;
  const button = `<div class="download-control">
    <a class="btn btn-grad download-main" href="#telecharger">${download}</a>
    <details class="download-options" name="download-options">
      <summary class="btn" aria-label="${choose}" title="${choose}"><span class="download-chevron" aria-hidden="true"></span></summary>
      <div class="download-menu">
        ${platforms.map(option).join("\n")}
        <a class="download-releases" href="${releases}">${all}</a>
      </div>
    </details>
  </div>`;
  const cards = platforms
    .map(
      (platform) => `<div class="card dlcard">
    <span class="os">${icon(platform)} ${platform.name}</span>
    <span class="osx"><code>${platform.format}</code> · ${platform.architecture}</span>
    <a class="btn btn-grad small" href="${links[platform.id] ?? latest}" aria-label="${forPlatform(platform)}">${download}</a>
    ${
      platform.id === "linux" && (links.deb || links.rpm)
        ? `<div class="download-formats">
      ${links.deb ? `<a href="${links.deb}">.deb</a>` : ""}
      ${links.rpm ? `<a href="${links.rpm}">.rpm</a>` : ""}
    </div>`
        : ""
    }
  </div>`,
    )
    .join("\n");
  return source
    .replaceAll("<!-- DOWNLOAD_BUTTON -->", button)
    .replace("<!-- DOWNLOAD_CARDS -->", cards);
}
