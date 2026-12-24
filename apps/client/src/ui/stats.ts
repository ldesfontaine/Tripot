import { fpsPref, onSetting, pingPref } from "../games/common/prefs.js";
import { readPerf } from "../perf.js";
import { h } from "./dom.js";

/** Images par seconde et ping, en haut de l'écran, pour qui les a demandés (Réglages, Interface). Rien ne tourne sinon. */
export class Stats {
  readonly el = h("p", { class: "stats", attrs: { hidden: true, "aria-hidden": "true" } });
  private timer = 0;

  constructor(private readonly ping: () => number | null) {
    onSetting(() => this.set());
    this.set();
  }

  private set(): void {
    const on = fpsPref.get() === "oui" || pingPref.get() === "oui";
    clearInterval(this.timer);
    this.el.hidden = !on;
    if (!on) return;
    this.timer = window.setInterval(() => this.draw(), 500);
    this.draw();
  }

  private draw(): void {
    const rtt = this.ping();
    const parts = [fpsPref.get() === "oui" ? `${Math.round(readPerf().rate)} i/s` : "", pingPref.get() === "oui" && rtt !== null ? `${Math.round(rtt)} ms` : ""];
    this.el.textContent = parts.filter(Boolean).join("   ");
  }
}
