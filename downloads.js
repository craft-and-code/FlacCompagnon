/** Select the desktop installer using browser OS signals. */
export function desktopPlatform(browser) {
  const { userAgent, maxTouchPoints, userAgentData } = browser;
  const platform = userAgentData?.platform || browser.platform;
  if (userAgentData?.mobile || /Android|CrOS|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return;
  if (/^Mac/i.test(platform) && maxTouchPoints < 2) return "macos";
  if (/^(Win|Linux)/i.test(platform) && /x86_64|x64|WOW64/i.test(`${platform} ${userAgent}`))
    return /^Win/i.test(platform) ? "windows" : "linux";
}

/** Leave native links in place even when the OS or release is unavailable. */
export function initDownloads(document, browser) {
  const current = desktopPlatform(browser);
  const controls = document.querySelectorAll(".download-control");
  for (const control of controls) {
    const main = control.querySelector(".download-main");
    const details = control.querySelector(".download-options");
    const summary = details.querySelector("summary");
    const installer = [...details.querySelectorAll("[data-installer]")].find(
      (link) => link.dataset.installer === current,
    );
    if (installer) {
      main.href = installer.href;
      main.title = installer.getAttribute("aria-label");
      main.setAttribute("aria-label", main.title);
    }

    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && details.open) {
        event.preventDefault();
        details.open = false;
        summary.focus();
      }
    });
    details.querySelector(".download-menu").addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        details.open = false;
        summary.focus({ preventScroll: true });
      }
    });
  }
  document.addEventListener("click", (event) => {
    for (const menu of document.querySelectorAll(".download-options[open]")) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });
}
