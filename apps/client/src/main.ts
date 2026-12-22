import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";
import "./styles/base.css";
import "./styles/platform.css";
import "./styles/door.css";
import "./styles/table.css";
import "./styles/stick.css";
import { readPerf } from "./perf.js";
import { consumeHash } from "./storage.js";
import { App } from "./ui/app.js";

consumeHash();
const root = document.getElementById("app");
if (root) new App(root).start();

// Relevé de rendu, lisible depuis la console et par le test d'endurance.
Object.assign(window, { tripotPerf: readPerf });
