import { AppView } from "./components/AppView";
import { createAppState } from "./components/createAppState";
import { CompareWindow } from "./compare/CompareWindow";
import { HelpCenter } from "./components/HelpCenter";
import { UpdateCenter } from "./components/UpdateDialog";
import { useUpdateCheck } from "./components/useUpdateCheck";
import { PreferredPalette } from "./inspection/viewPalette";
import { PreferencesWindow } from "./preferences/PreferencesWindow";

/** One Solid owner keeps native subscriptions alive across panel changes. */
export function App() {
  const app = createAppState();
  const updates = useUpdateCheck();
  return (
    <>
      <PreferredPalette.Provider value={() => app.spectrogram.color}>
        <AppView app={app} />
      </PreferredPalette.Provider>
      <HelpCenter />
      <CompareWindow
        selected={() => {
          const chosen = new Set(app.selection.selectedPaths);
          return app.displayedFiles().filter((file) => chosen.has(file.path));
        }}
      />
      <UpdateCenter updates={updates} />
      <PreferencesWindow
        spectrogram={app.spectrogram}
        checks={app.analysis.checks}
        tags={app.tagMode}
        tagModeLocked={() => app.tagPanelRef.current?.modeChangeBlocked() ?? false}
        updates={updates}
      />
    </>
  );
}
