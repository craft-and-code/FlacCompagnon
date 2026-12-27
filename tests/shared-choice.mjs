import assert from "node:assert/strict";

/** Exercise the shared popup in its document portal, as a pointer user would. */
export function chooseOption(label, item) {
  const trigger = document.querySelector(`[role="combobox"][aria-label="${label}"]`);
  assert.ok(trigger, label);
  trigger.click();
  const option = [...document.querySelectorAll('[role="listbox"] [role="option"]')]
    .find((entry) => entry.textContent.trim() === item);
  assert.ok(option, item);
  option.click();
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
}
