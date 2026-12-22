/* Lecture des relevés d'endurance : une valeur stable ne monte plus une fois le régime atteint. */

export interface Sample {
  game: string;
  round: number;
  realMin: number;
  virtualH: number;
  heapMo: number;
  nodes: number;
  listeners: number;
  timers: number;
  rafs: number;
  contexts: number;
  geometries: number;
  textures: number;
  calls: number;
  triangles: number;
  cpuMs: number;
  serverMo: number;
  stateKo: number;
}

type Key = Exclude<keyof Sample, "game">;

/** Ce qu'on surveille : hausse tolérée entre le deuxième quart et le dernier (absolue, relative). */
const WATCH: { key: Key; label: string; abs: number; rel: number; digits: number; perGame?: boolean; peak?: boolean }[] = [
  { key: "heapMo", label: "Tas JavaScript après GC (Mo)", abs: 1.5, rel: 0.08, digits: 1 },
  { key: "nodes", label: "Nœuds DOM", abs: 40, rel: 0.05, digits: 0 },
  { key: "listeners", label: "Écouteurs d'événements", abs: 12, rel: 0.05, digits: 0 },
  { key: "timers", label: "Minuteries actives dans la salle", abs: 1, rel: 0, digits: 0 },
  { key: "contexts", label: "Contextes WebGL vivants dans la salle", abs: 0, rel: 0, digits: 0 },
  // Un niveau de bâtiment n'est envoyé à la carte qu'à sa première apparition : le total varie avec la partie.
  { key: "geometries", label: "Géométries en jeu", abs: 8, rel: 0, digits: 0, perGame: true },
  { key: "textures", label: "Textures en jeu", abs: 1, rel: 0, digits: 0, perGame: true },
  { key: "serverMo", label: "Mémoire du serveur (Mo)", abs: 12, rel: 0.1, digits: 0 },
  // Le relevé tombe avant ou après l'écriture de fin de partie (3 ou 17 Ko) : on compare les pointes.
  { key: "stateKo", label: "Sauvegarde, pointe (Ko)", abs: 8, rel: 0.1, digits: 1, peak: true },
];

/** En dessous, un quart ne contient pas les trois jeux : on comparerait un plateau à un combat. */
export const ENOUGH = 12;

const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

export function verdict(samples: Sample[]): { ok: boolean; text: string } {
  if (!samples.length) return { ok: false, text: "Aucune partie terminée.\n" };
  const quarter = (from: number, to: number, list: Sample[]) => list.slice(Math.floor(list.length * from), Math.max(Math.floor(list.length * from) + 1, Math.ceil(list.length * to)));
  const enough = samples.length >= ENOUGH;
  let ok = enough;
  const rows: string[] = [];
  for (const w of WATCH) {
    const groups = w.perGame ? [...new Set(samples.map((s) => s.game))].map((g) => [`${w.label}, ${g}`, samples.filter((s) => s.game === g)] as const) : [[w.label, samples] as const];
    for (const [label, list] of groups) {
      const first = list[0]![w.key];
      const read = w.peak ? (a: number[]) => Math.max(...a) : median;
      const mid = read(quarter(0.25, 0.5, list).map((s) => s[w.key]));
      const end = read(quarter(0.75, 1, list).map((s) => s[w.key]));
      const good = end - mid <= Math.max(w.abs, mid * w.rel);
      ok &&= good;
      const f = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: w.digits, maximumFractionDigits: w.digits });
      rows.push(`| ${label} | ${f(first)} | ${f(mid)} | ${f(end)} | ${!enough ? "trop tôt" : good ? "stable" : "MONTE"} |`);
    }
  }
  const last = samples.at(-1)!;
  const head = `${samples.length} parties, ${last.virtualH.toFixed(1)} h de jeu en ${last.realMin.toFixed(0)} min réelles, sans recharger la page.`;
  return { ok, text: `${head}\n\n| Mesure | Au début | À mi-parcours | À la fin | Verdict |\n|---|---:|---:|---:|---|\n${rows.join("\n")}\n` };
}

export interface Run {
  began: Date;
  hours: number;
  real: boolean;
  /** Absent tant que l'endurance tourne. error : elle s'est arrêtée avant l'heure. */
  end?: { at: Date; error?: unknown };
}

const utc = (d: Date): string => `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Le relevé complet : la première ligne dit si l'endurance tourne, s'est terminée ou a planté. */
export function report(samples: Sample[], run: Run): { ok: boolean; text: string } {
  const v = verdict(samples);
  const since = `lancé le ${utc(run.began)}`;
  let head: string;
  let ok = false;
  if (!run.end) head = `En cours, ${since}${run.real ? `, fin prévue vers ${utc(new Date(run.began.getTime() + run.hours * 3_600_000))}` : ""}. Relevé du ${utc(new Date())}.`;
  else if ("error" in run.end) {
    const e = run.end.error;
    head = `Planté le ${utc(run.end.at)}, ${since}, après ${samples.length} parties et ${(samples.at(-1)?.virtualH ?? 0).toFixed(1)} h de jeu sur ${run.hours} h prévues.\n\n\`\`\`\n${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n\`\`\``;
  } else {
    ok = v.ok;
    head = `Terminé le ${utc(run.end.at)}, ${since} : ${samples.length < ENOUGH ? `trop court pour conclure (il faut ${ENOUGH} parties)` : ok ? "tout est resté stable" : "une valeur monte sans se stabiliser"}.`;
  }
  return { ok, text: `${head}\n\n${v.text}` };
}
