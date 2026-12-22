/*
 * Sonde de mémoire du serveur, chargée par le banc d'endurance (node -r). Elle n'est pas dans le serveur livré
 * et ne force aucun nettoyage, qui cacherait justement ce qu'on cherche : elle note la mémoire totale à
 * intervalle régulier, et le tas juste après chaque nettoyage complet décidé par le moteur.
 *
 * La mémoire totale mêle deux choses : `own`, ce que le serveur a vraiment demandé, et `mapped`, les pages du
 * programme Node chargées depuis le disque au fur et à mesure qu'elles servent, que le système peut reprendre.
 */
const { appendFileSync, readFileSync } = require("node:fs");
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

/** Mo, d'après le noyau (Linux). */
const kernel = () => {
  const s = readFileSync("/proc/self/status", "utf8");
  const read = (k) => mo(Number(new RegExp(`${k}:\\s+(\\d+)`).exec(s)[1]) * 1024);
  return { own: read("RssAnon"), mapped: read("RssFile") };
};

const began = Date.now();
const note = () => {
  const m = process.memoryUsage();
  const line = { min: Math.round((Date.now() - began) / 600) / 100, rss: mo(m.rss), ...kernel(), heap: mo(m.heapUsed), heapTotal: mo(m.heapTotal), external: mo(m.external), afterGc: after, majors };
  appendFileSync(file, `${JSON.stringify(line)}\n`);
};
setInterval(note, Number(process.env.SOAK_PROBE_MS)).unref();
