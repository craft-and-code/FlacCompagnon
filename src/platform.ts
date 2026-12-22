/** Platform conventions for UI labels and keyboard shortcuts. */
export function desktopPlatform(): "macos" | "windows" | "other" {
  const agent = typeof window === "undefined" ? "" : window.navigator.userAgent;
  if (agent.includes("Mac")) return "macos";
  return agent.includes("Windows") ? "windows" : "other";
}
