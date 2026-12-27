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

/** Match only uploaded desktop installers in the latest stable release. */
export function installerLinks(release) {
  const tag = release?.tag_name;
  if (
    typeof tag !== "string" ||
    !/^v\d+\.\d+\.\d+$/.test(tag) ||
    release.draft !== false ||
    release.prerelease !== false ||
    !Array.isArray(release.assets)
  )
    return {};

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
