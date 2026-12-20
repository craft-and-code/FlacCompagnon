import { AppView } from "./components/AppView";
import { createAppState } from "./components/createAppState";
import { HelpCenter } from "./components/HelpCenter";
import { UpdateCenter } from "./components/UpdateDialog";

/** One Solid owner keeps native subscriptions alive across panel changes. */
export function App() {
  const app = createAppState();
  return (
    <>
      <AppView app={app} />
      <HelpCenter />
      <UpdateCenter />
    </>
  );
}
