/*
 * Un vrai Chromium, le vrai TCP du noyau, une vraie coupure : l'avalanche au retour ressemble-t-elle à celle du banc ?
 *   pnpm antilag:gel [aller-retour ms]
 * Linux seulement, sans droits particuliers (espaces de noms). Voir routeur.py.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { palets } from "../../packages/shared/src/net/bench/palets.ts";
import { silenceEnd } from "../../packages/shared/src/net/bench/spikes.ts";
import type { Notes } from "./page.ts";

const rtt = Number(process.argv[2] ?? 200);
const FREEZES = [500, 1000, 2000].map((ms, k) => ({ at: 6000 + k * 7000, ms }));
const dir = mkdtempSync(join(tmpdir(), "gel-"));

function run(mode: "perdre" | "retenir"): Promise<{ zero: number; notes: Notes }> {
  const out = join(dir, `${mode}.json`);
  const args = ["-Urn", "python3", "-I", "scripts/gel/routeur.py", String(rtt), FREEZES.map((f) => `${f.at}:${f.ms}`).join(","), mode, join(dir, `${mode}.log`)];
  const child = spawn("unshare", [...args, "--", process.execPath, "--import", "tsx", "scripts/gel/serveur.ts", "--", process.execPath, "scripts/gel/navigateur.mjs", "26000", out], { stdio: ["ignore", "pipe", "inherit"] });
  let text = "";
  child.stdout.on("data", (d: Buffer) => (text += d));
  return new Promise((ok, no) =>
    child.on("close", (code) => {
      const zero = Number(/zero (\d+)/.exec(text)?.[1]);
      if (code || !zero) no(new Error(`essai « ${mode} » : code ${code}\n${text.slice(-600)}\n${readFileSync(join(dir, `${mode}.log`), "utf8")}`));
      else ok({ zero, notes: JSON.parse(readFileSync(out, "utf8")) as Notes });
    }),
  );
}

const f = (v: number, w = 7) => v.toFixed(0).padStart(w);
console.log(`Chromium, TCP réel, aller-retour ${rtt} ms. Témoin : 20 messages/s sans retenue ; jeu : le module.`);
console.log("panne            | silence : banc   réel | témoin : en retard  1re vague  tout arrivé après | jeu : 1re vague  en 1 s | bonds de soi  signe  message");
for (const mode of ["perdre", "retenir"] as const) {
  const { zero, notes } = await run(mode);
  for (const { at, ms } of FREEZES) {
    const from = zero + at;
    // Une vague : des messages à moins de 25 ms les uns des autres, là où le témoin en envoie un toutes les 50 ms.
    const wave = (l: number[]) => {
      const first = l.findIndex((t) => t > from + ms - 5);
      let i = first;
      while (i + 1 < l.length && l[i + 1]! - l[i]! < 25) i++;
      return { n: i - first + 1, start: l[first]! - from, second: l.filter((t) => t >= l[first]! && t < l[first]! + 1000).length };
    };
    const [t, g] = [wave(notes.temoin), wave(notes.jeu)];
    // Le témoin envoie à rythme fixe : il est à jour quand son compte rejoint ce rythme.
    const due = (at: number) => notes.temoin.filter((x) => x < from).length + (at - from) / 50;
    const behind = Math.round(due(from + t.start) - notes.temoin.filter((x) => x < from + t.start).length);
    const caught = notes.temoin.find((x, i) => x > from + ms && i + 1 >= due(x) - 1.5)! - from - t.start;
    const images = notes.images.filter((m) => m.t > from && m.t < from + ms + 3000);
    const jumps = images.filter((m, i) => i && (m.t - images[i - 1]!.t) < 60 && Math.hypot(m.x - images[i - 1]!.x, m.y - images[i - 1]!.y) > 3 * palets.pace * Math.max(1, (m.t - images[i - 1]!.t) / 16.7) * 1.1).length;
    const sign = images.find((m) => m.health !== "bon");
    const lost = images.find((m) => m.health === "coupé");
    const end = silenceEnd({ at: 0, ms, kind: mode === "perdre" ? "cut" : "hold", way: "both" }, rtt) + (mode === "perdre" ? rtt / 2 : 0);
    console.log(`${mode.padEnd(8)} ${f(ms, 5)} ms |${f(end, 15)} ${f(t.start, 6)} |${f(behind, 19)} ${f(t.n, 10)} ${f(caught, 15)} ms |${f(g.n, 15)} ${f(g.second, 8)} |${f(jumps, 13)} ${sign ? f(sign.t - from) : "      —"} ${lost ? f(lost.t - from) : "      —"}`);
  }
}
rmSync(dir, { recursive: true, force: true });
