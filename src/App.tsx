import { AppView } from "./components/AppView";
import { createAppState } from "./components/createAppState";
import { HelpCenter } from "./components/HelpCenter";
import { UpdateCenter } from "./components/UpdateDialog";
import { PreferencesWindow } from "./preferences/PreferencesWindow";

/** One Solid owner keeps native subscriptions alive across panel changes. */
export function App() {
  const app = createAppState();
  return (
    <>
      <AppView app={app} />
      <HelpCenter />
      <UpdateCenter />
      <PreferencesWindow spectrogram={app.spectrogram} />
    </>
  );
}
