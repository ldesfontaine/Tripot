/*
 * Sonde de mémoire du serveur, chargée par le banc d'endurance (node -r). Elle n'est pas dans le serveur livré
 * et ne force aucun nettoyage, qui cacherait justement ce qu'on cherche : elle note la mémoire totale à
 * intervalle régulier, et le tas juste après chaque nettoyage complet décidé par le moteur.
 */
const { appendFileSync } = require("node:fs");
const { PerformanceObserver, constants } = require("node:perf_hooks");

const file = process.env.SOAK_PROBE;
const mo = (n) => Math.round((n / 1_048_576) * 100) / 100;
let after = null;
let majors = 0;
new PerformanceObserver((list) => {
  if (!list.getEntries().some((e) => e.detail.kind === constants.NODE_PERFORMANCE_GC_MAJOR)) return;
  majors++;
  after = mo(process.memoryUsage().heapUsed);
}).observe({ entryTypes: ["gc"] });

const began = Date.now();
const note = () => {
  const m = process.memoryUsage();
  const line = { min: Math.round((Date.now() - began) / 600) / 100, rss: mo(m.rss), heap: mo(m.heapUsed), heapTotal: mo(m.heapTotal), external: mo(m.external), afterGc: after, majors };
  appendFileSync(file, `${JSON.stringify(line)}\n`);
};
setInterval(note, Number(process.env.SOAK_PROBE_MS)).unref();
