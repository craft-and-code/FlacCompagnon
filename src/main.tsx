// Mount the desktop UI; native window visibility is managed by App.
import { render } from "solid-js/web";
import { App } from "./App";
import "./shared.css";
import "./theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing.");
render(() => <App />, root);
