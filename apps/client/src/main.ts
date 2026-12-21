import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "./styles.css";
import { consumeHash } from "./storage.js";
import { App } from "./ui/app.js";

const { room } = consumeHash();
const root = document.getElementById("app");
if (root) new App(root, room).start();
