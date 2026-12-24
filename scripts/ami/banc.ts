/*
 * Banc des parties portées par un joueur : un vrai serveur, un Chromium par joueur, chacun dans son réseau derrière sa box, et entre eux
 * routeur.py qui retarde, perd ou coupe de vrais paquets IP. Rien ne sort de la machine : le serveur STUN est de poche.
 * Un script s'en sert ainsi : `await inside(import.meta.url)` puis `withFriends(…)`. Prérequis : pnpm build.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { PASSWORD, click, createRoom, findChromium } from "../lib/harness.mjs";
import { installBlinds } from "../lib/tape.mjs";

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const PORT = 8787;
const STUN = 3478;
const ipOf = (k: number): string => `10.9.0.${k + 1}`;

/** Relance ce script dans un espace à part, où l'on a le droit de créer des réseaux. */
export async function inside(url: string): Promise<void> {
  if (process.env.AMI_BANC) return;
  const child = spawn("unshare", ["-Urn", process.execPath, "--import", "tsx", fileURLToPath(url), ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, AMI_BANC: "1" } });
  process.exit(await new Promise<number>((ok) => child.on("close", (c) => ok(c ?? 1))));
}

export interface Plan {
  /** Pseudos ; le premier mène la salle. */
  names: string[];
  /** Aller-retour entre un joueur et le serveur, et entre deux joueurs (ms). */
  server: (name: string) => number;
  between: (a: string, b: string) => number;
  loss?: number;
  box?: (name: string) => "cone" | "symetrique" | "aucune";
  game?: "thestick" | "theheist" | "monoflop" | "jour-de-paie";
  /** L'option du site, allumée par défaut. */
  carry?: boolean;
  env?: Record<string, string>;
  /** Dessiner pour de vrai : pour des photos. */
  draw?: boolean;
}

export interface Friend {
  name: string;
  page: Page;
  browser: Browser;
  /** Le processus de son navigateur : pour le couper net. */
  pid: () => number;
  /** Débranche son câble, de maintenant à dans `ms`. */
  unplug: (ms: number) => void;
}

export interface Bench {
  friends: Friend[];
  errors: string[];
  /** Demandes reçues par le serveur STUN. */
  stun: () => number;
  serverPid: number;
  /** Lignes du journal du serveur, avec leur heure. */
  journal: () => { at: number; text: string }[];
  salon: string;
  work: string;
}

export async function withFriends(plan: Plan, run: (b: Bench) => Promise<void>): Promise<void> {
  mkdirSync("e2e-out", { recursive: true });
  const work = mkdtempSync(resolve("e2e-out", "ami-"));
  const data = join(work, "data");
  mkdirSync(data);
  if (plan.carry !== false) writeFileSync(join(data, "site.json"), JSON.stringify({ carry: true }));
  const all = ["serveur", ...plan.names];
  const trip = (a: number, b: number): number => (a === b ? 0 : a === 0 ? plan.server(all[b]!) : b === 0 ? plan.server(all[a]!) : plan.between(all[a]!, all[b]!)) / 2;
  const cuts = join(work, "coupures");
  writeFileSync(cuts, "");
  writeFileSync(join(work, "plan.json"), JSON.stringify({ sites: all.map((name, k) => ({ ip: ipOf(k), box: k ? (plan.box?.(name) ?? "cone") : "aucune" })), aller: all.map((_, a) => all.map((__, b) => trip(a, b))), pertes: plan.loss ?? 0, coupures: cuts }));
  const children: ChildProcess[] = [];
  const browsers: Browser[] = [];
  const errors: string[] = [];
  let strange = "";
  try {
    const router = spawn("python3", ["-I", "scripts/ami/routeur.py", join(work, "plan.json")], { stdio: ["ignore", "pipe", "inherit"] });
    children.push(router);
    const pids = await new Promise<string[]>((ok, ko) => {
      let text = "";
      router.stdout!.on("data", (d) => {
        text += d;
        if (text.includes("\n")) ok(text.split("\n")[0]!.split(" "));
        strange = text.split("\n").slice(1).join("\n");
      });
      router.on("close", (c) => ko(new Error(`routeur arrêté (${c})`)));
    });
    const at = (k: number, cmd: string[], env: Record<string, string> = {}): ChildProcess => {
      const c = spawn("nsenter", ["-t", pids[k]!, "-n", "--", ...cmd], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...env } });
      children.push(c);
      return c;
    };
    const stunLog = join(work, "stun");
    writeFileSync(stunLog, "");
    at(0, [process.execPath, "scripts/ami/stun.mjs", String(STUN), stunLog]);
    const base = `http://${ipOf(0)}:${PORT}`;
    const server = at(0, [process.execPath, "apps/server/dist/index.js"], { TRIPOT_HOST: "0.0.0.0", TRIPOT_ALLOW_INSECURE_PUBLIC: "1", TRIPOT_PORT: String(PORT), TRIPOT_DATA_DIR: data, TRIPOT_PUBLIC_URL: base, TRIPOT_STUN: `stun:${ipOf(0)}:${STUN}`, ...plan.env });
    const hostLink = await new Promise<string>((ok, ko) => {
      let text = "";
      setTimeout(() => ko(new Error("le serveur ne démarre pas")), 20_000).unref();
      server.stdout!.on("data", (d) => {
        text += d;
        writeFileSync(join(work, "serveur.log"), text);
        const m = /(http:\/\/\S+#invite=[\w-]+)/.exec(text);
        if (m && text.includes("écoute")) ok(m[1]!);
      });
    });
    // Un navigateur par joueur, lancé dans son réseau.
    const wrap = join(work, "chromium");
    writeFileSync(wrap, `#!/bin/sh\necho $$ > "$AMI_PID"\nexec nsenter -t "$AMI_SITE" -n -- "${findChromium()}" "$@"\n`);
    chmodSync(wrap, 0o755);
    const friends = await Promise.all(
      plan.names.map(async (name, k): Promise<Friend> => {
        const browser = await chromium.launch({ executablePath: wrap, args: ["--no-sandbox"], env: { ...process.env, AMI_SITE: pids[k + 1]!, AMI_PID: join(work, `pid${k}`) } as Record<string, string> });
        browsers.push(browser);
        const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
        page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
        page.on("console", (m) => m.type() === "error" && !/Cross-Origin-Opener-Policy|ERR_NETWORK_CHANGED|ERR_CONNECTION|WebSocket connection|ERR_INTERNET|ERR_ADDRESS/.test(m.text()) && errors.push(`[${name}] ${m.text()}`));
        await page.addInitScript("globalThis.__name ??= (f) => f");
        // Rien n'est dessiné pour de vrai, sauf si l'on photographie : quatre navigateurs sans carte graphique étoufferaient la machine.
        if (!plan.draw) await installBlinds(page);
        return {
          name, page, browser,
          pid: () => Number(readFileSync(join(work, `pid${k}`), "utf8")),
          unplug: (ms) => writeFileSync(cuts, `${readFileSync(cuts, "utf8")}${k + 1}:${Date.now()}:${Date.now() + ms}\n`),
        };
      }),
    );
    const [host, ...guests] = friends as [Friend, ...Friend[]];
    const open = (link: string): string => link.replace(`${base}/`, `${base}/?debug&fast`);
    await host.page.goto(open(hostLink));
    await host.page.fill("#pseudo", host.name);
    await host.page.fill("#mot-de-passe", PASSWORD);
    await host.page.keyboard.press("Enter");
    await host.page.locator("button:has-text(\"C'est parti\")").dispatchEvent("click");
    const salon = await createRoom(host.page, plan.game ?? "thestick");
    // Des invités ordinaires : le lien de la salle, un pseudo, et c'est tout.
    await Promise.all(
      guests.map(async ({ name, page }) => {
        await page.goto(open(salon));
        await page.fill("#pseudo", name);
        await page.keyboard.press("Enter");
        await page.locator("button:has-text('prêt')").first().waitFor({ timeout: 60_000 });
      }),
    );
    const bench: Bench = { friends, errors, stun: () => readFileSync(stunLog, "utf8").split("\n").filter(Boolean).length, serverPid: server.pid!, salon, work, journal: () => readFileSync(join(work, "serveur.log"), "utf8").split("\n").flatMap((l) => (/^\[([^\]]+)\] (.*)$/.exec(l) ? [{ at: Date.parse(RegExp.$1), text: RegExp.$2 }] : [])) };
    try {
      await run(bench);
    } catch (e) {
      // De quoi comprendre sans tout rejouer.
      console.log("journal du serveur :", bench.journal().slice(-8).map((l) => l.text).join(" | "));
      for (const f of friends) console.log(f.name, await f.page.evaluate(() => JSON.stringify((window as any).__porteur?.() ?? null, (k, v) => (k === "view" ? undefined : v)).slice(0, 1500)).catch(() => "page fermée"));
      throw e;
    }
  } finally {
    await Promise.all(browsers.map((b) => b.close().catch(() => {})));
    for (const c of children.reverse()) c.kill();
    await sleep(300);
    // Un paquet parti vers une adresse que le banc ne connaît pas : la page a appelé quelqu'un d'autre.
    const seen = strange ? (JSON.parse(strange) as { ailleurs: Record<string, number> }).ailleurs : {};
    if (Object.keys(seen).length) console.log("paquets partis ailleurs :", seen);
    if (errors.length) console.log(`erreurs dans les pages :\n${errors.slice(0, 20).join("\n")}`);
    if (existsSync(work) && !process.env.AMI_GARDE) rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Part d'un cœur que prend vraiment l'ouvrier de ce joueur, comptée par le système : la page, elle, ne voit que du temps qui passe, attente comprise. */
export async function workerShare(f: Friend, ms = 4000): Promise<number> {
  const read = (path: string): string => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  };
  // « pid (nom) état ppid … utime stime » : le nom peut contenir des espaces.
  const fields = (stat: string): string[] => stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const parents = new Map(readdirSync("/proc").filter((d) => /^\d+$/.test(d)).map((d) => [Number(d), Number(fields(read(`/proc/${d}/stat`))[1])]));
  const under = (pid: number): boolean => pid === f.pid() || (parents.has(pid) && under(parents.get(pid)!));
  const threads = [...parents.keys()].filter(under).flatMap((pid) => {
    try {
      return readdirSync(`/proc/${pid}/task`).map((t) => `/proc/${pid}/task/${t}/`).filter((t) => read(`${t}comm`).startsWith("DedicatedWorker"));
    } catch {
      return [];
    }
  });
  const spent = (): number => threads.reduce((n, t) => n + fields(read(`${t}stat`)).slice(11, 13).reduce((a, b) => a + (Number(b) || 0), 0), 0);
  const [was, at] = [spent(), Date.now()];
  await sleep(ms);
  // Le noyau compte en centièmes de seconde.
  return ((spent() - was) * 10) / (Date.now() - at);
}

/** Chacun répond à la demande de liaison directe. */
export const accept = (f: Friend, label = /prendre la suite|je peux héberger|J'héberge/): Promise<void> => f.page.locator(".carrier-ask .btn").filter({ hasText: label }).first().dispatchEvent("click", undefined, { timeout: 30_000 });

/** Le choix de l'hôte est validé : plus d'attente ni d'essai, et c'est bien lui. Sinon, la phrase que lit l'hôte. */
export async function settled(host: Friend, who: string): Promise<void> {
  const status = host.page.locator(".carrier-status");
  await status.waitFor({ state: "detached", timeout: 40_000 }).catch(() => {});
  if (await status.count()) throw new Error(`choix pas validé : ${await status.innerText()}`);
  if (!(await host.page.locator('.host-row[aria-checked="true"]', { hasText: who }).count())) throw new Error(`${who} n'est pas le porteur choisi`);
}

/** L'hôte choisit qui porte. */
export const choose = (host: Friend, who: string): Promise<void> => host.page.locator(".host-table .host-row", { hasText: who }).first().dispatchEvent("click");

export const readyAll = async (friends: Friend[]): Promise<void> => {
  await Promise.all(friends.slice(1).map((f) => click(f.page, "text=Je suis prêt")));
};
