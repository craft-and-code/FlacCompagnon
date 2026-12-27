import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { installerLinks, releaseBadge, renderDownloads } from "../scripts/site/downloads.mjs";
import { desktopPlatform, initDownloads } from "../site/downloads.js";

const release = {
  tag_name: "v1.2.3",
  draft: false,
  prerelease: false,
  assets: [
    { name: "FlacCompagnon-App_1.2.3_macOS-AppleSilicon.dmg", state: "uploaded" },
    { name: "FlacCompagnon-App_1.2.3_Windows-x64.msi", state: "uploaded" },
    { name: "FlacCompagnon-App_1.2.3_x86_64.AppImage", state: "uploaded" },
    { name: "FlacCompagnon-App_1.2.3_Linux-x86_64.deb", state: "uploaded" },
    { name: "FlacCompagnon-App_1.2.3_Linux-x86_64.rpm", state: "new" },
    { name: "FlacCompagnon-CLI_1.2.3_Windows-x64.zip", state: "uploaded" },
  ],
};

test("the site links only to uploaded installers from a stable release", () => {
  assert.deepEqual(Object.keys(installerLinks(release)), ["macos", "windows", "linux", "deb"]);
  assert.match(
    installerLinks(release).macos,
    /\/download\/v1\.2\.3\/FlacCompagnon-App_1\.2\.3_macOS-AppleSilicon\.dmg$/,
  );
  assert.deepEqual(installerLinks({ ...release, tag_name: "v1/unsafe" }), {});
  assert.deepEqual(installerLinks({ ...release, draft: true }), {});
  assert.deepEqual(installerLinks({ ...release, prerelease: true }), {});
});

test("the README badge displays the published version with a readable fallback", () => {
  const { window } = new JSDOM(releaseBadge(release), { contentType: "image/svg+xml" });
  try {
    assert.equal(window.document.querySelector("title").textContent, "download: v1.2.3");
    assert.equal(
      window.document.querySelector("svg").getAttribute("aria-label"),
      "download: v1.2.3",
    );
  } finally {
    window.close();
  }
  for (const invalid of [
    undefined,
    { ...release, prerelease: true },
    { ...release, tag_name: "<bad>" },
  ]) {
    assert.match(releaseBadge(invalid), /<title>download: latest release<\/title>/);
    assert.doesNotMatch(releaseBadge(invalid), /<bad>/);
  }
});

test("unsupported architectures and iPads displaying the desktop site are not sent an installer", () => {
  const platform = (name, userAgent, maxTouchPoints = 0) =>
    desktopPlatform({ platform: name, userAgent, maxTouchPoints });
  assert.equal(platform("Win32", "Windows NT 10.0; Win64; x64"), "windows");
  assert.equal(platform("Linux x86_64", "X11; Linux x86_64"), "linux");
  assert.equal(platform("MacIntel", "Macintosh; Intel Mac OS X 10_15_7"), "macos");
  assert.equal(platform("MacIntel", "Macintosh; Intel Mac OS X 10_15_7", 5), undefined);
  assert.equal(platform("Linux x86_64", "Linux; Android; Mobile"), undefined);
  assert.equal(platform("Linux x86_64", "X11; CrOS x86_64"), undefined);
  assert.equal(platform("Linux aarch64", "X11; Linux aarch64"), undefined);
  assert.equal(platform("Win32", "Windows NT 10.0; ARM"), undefined);
});

test("the OS shortcut selects the same asset in both buttons and Escape returns focus", () => {
  const page = renderDownloads(
    "<!-- DOWNLOAD_BUTTON --><!-- DOWNLOAD_BUTTON --><!-- DOWNLOAD_CARDS -->",
    "fr",
    release,
  );
  const { window } = new JSDOM(page, { url: "https://example.com/" });
  try {
    const { document } = window;
    initDownloads(document, { platform: "Linux x86_64", userAgent: "X11", maxTouchPoints: 0 });
    const primary = document.querySelectorAll(".download-main");
    assert.equal(primary.length, 2);
    for (const link of primary) assert.equal(link.href, installerLinks(release).linux);
    assert.equal(document.querySelectorAll(".dlcard img").length, 3);
    assert.equal(document.querySelector(".download-formats a").href, installerLinks(release).deb);
    const menu = document.querySelector("details");
    menu.open = true;
    menu
      .querySelector("a")
      .dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(menu.open, false);
    assert.equal(document.activeElement, menu.querySelector("summary"));
  } finally {
    window.close();
  }
});

test("an unavailable installer preserves the download section and GitHub fallback", () => {
  const page = renderDownloads("<!-- DOWNLOAD_BUTTON --><!-- DOWNLOAD_CARDS -->", "en", undefined);
  const { window } = new JSDOM(page);
  try {
    initDownloads(window.document, {
      platform: "MacIntel",
      userAgent: "Macintosh",
      maxTouchPoints: 0,
    });
    assert.equal(
      window.document.querySelector(".download-main").getAttribute("href"),
      "#telecharger",
    );
    assert.match(window.document.querySelector(".dlcard a").href, /\/releases\/latest$/);
    assert.equal(
      window.document.querySelector(".download-options summary").ariaLabel,
      "Choose an operating system",
    );
  } finally {
    window.close();
  }
});
