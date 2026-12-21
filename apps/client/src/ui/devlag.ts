import { NO_LAG, type LagConfig } from "@tripot/shared";
import { h } from "./dom.js";

/*
 * Panneau de simulation réseau (dev uniquement, F8). La latence est appliquée dans chaque
 * sens côté client : RTT ajouté ≈ 2 × latence. Réglages mémorisés dans localStorage.
 */

const KEY = "tripot.lag";

const PRESETS: { label: string; lag: LagConfig }[] = [
  { label: "Local", lag: NO_LAG },
  { label: "Même pays (~40 ms)", lag: { latencyMs: 20, jitterMs: 5, loss: 0 } },
  { label: "Transatlantique (~150 ms)", lag: { latencyMs: 75, jitterMs: 15, loss: 0.005 } },
  { label: "Antipodes (~300 ms)", lag: { latencyMs: 150, jitterMs: 40, loss: 0.02 } },
  { label: "Wifi pourri", lag: { latencyMs: 60, jitterMs: 80, loss: 0.05 } },
];

export function loadLag(): LagConfig {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...NO_LAG, ...(JSON.parse(raw) as Partial<LagConfig>) } : NO_LAG;
  } catch {
    return NO_LAG;
  }
}

export function mountLagPanel(root: HTMLElement, apply: (lag: LagConfig) => void): void {
  let lag = loadLag();
  const panel = h("aside", { class: "lagpanel", attrs: { hidden: true } });
  const info = h("p", { class: "muted" });

  const slider = (key: keyof LagConfig, label: string, max: number, step: number, fmt: (v: number) => string) => {
    const out = h("span", { class: "lag-val" });
    const input = h("input", { attrs: { type: "range", min: 0, max, step } });
    const sync = () => {
      input.value = String(lag[key]);
      out.textContent = fmt(lag[key]);
    };
    input.addEventListener("input", () => {
      lag = { ...lag, [key]: Number(input.value) };
      save();
    });
    syncers.push(sync);
    return h("label", { class: "lag-row" }, h("span", {}, label), input, out);
  };
  const syncers: (() => void)[] = [];
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(lag));
    apply(lag);
    for (const s of syncers) s();
    info.textContent = `RTT ajouté ≈ ${2 * lag.latencyMs} ms`;
  };

  panel.append(
    h("h3", {}, "Simulation réseau (dev) · F8"),
    h(
      "div",
      { class: "lag-presets" },
      ...PRESETS.map((p) => h("button", { class: "btn ghost small", on: { click: () => ((lag = p.lag), save()) } }, p.label)),
    ),
    slider("latencyMs", "Latence (aller)", 500, 5, (v) => `${v} ms`),
    slider("jitterMs", "Gigue ±", 200, 5, (v) => `${v} ms`),
    slider("loss", "Perte", 0.2, 0.005, (v) => `${(v * 100).toFixed(1)} %`),
    info,
  );
  root.append(panel);
  for (const s of syncers) s();
  info.textContent = `RTT ajouté ≈ ${2 * lag.latencyMs} ms`;

  window.addEventListener("keydown", (e) => {
    if (e.key === "F8") {
      e.preventDefault();
      panel.hidden = !panel.hidden;
    }
  });
}
