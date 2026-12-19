import { listen } from "@tauri-apps/api/event";
import { createSignal, onCleanup } from "solid-js";
import { HelpModal } from "./HelpModal";
import { helpTopicOf, type HelpTopicId } from "./helpTopics";

/** Opens the Help window from the native Help menu. Its items emit the same
 * `menu://action` event as every other menu item; `dispatchMenuAction`
 * ignores them, and help stays open to use even while the app is busy. */
export function HelpCenter() {
  const [topic, setTopic] = createSignal<HelpTopicId | null>(null);
  const unlisten = listen<string>("menu://action", (e) => {
    const next = helpTopicOf(e.payload);
    if (next) setTopic(next);
  });
  onCleanup(() => void unlisten.then((f) => f()));
  return <HelpModal topic={topic()} onTopic={setTopic} onClose={() => setTopic(null)} />;
}
