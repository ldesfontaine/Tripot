/*
 * Mise en scène de TheStick : un vrai serveur dans ce processus, des robots pour combattre, et la main
 * sur le monde du match (déclencher un événement, donner un objet). Pour les captures et les films : le
 * temps du match n'avance qu'à la demande, au pas de la caméra, quelle que soit la machine.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { loadConfig } from "../../apps/server/src/config.ts";
import { InviteStore, inviteLink } from "../../apps/server/src/invites.ts";
import { createTripotServer } from "../../apps/server/src/server.ts";
import { Act, BrHost, arenaOf, createWorld, encodeInputPacket, envAt, theStickGame, type BrEvent, type World } from "../../packages/shared/src/index.ts";
import { robotKeys, type RobotView } from "../../packages/shared/src/games/thestick/robot.ts";
import { BotClient } from "./bot-client.ts";
import { PASSWORD } from "./harness.mjs";
import { freeze, installClock, step } from "./tape.mjs";

/** Un vrai joueur tient la page, à travers une connexion simulée. */
export interface Link {
  rtt: number;
  jitter?: number;
  loss?: number;
}

export interface StickStage {
  page: Page;
  /** Le monde de la manche en cours. */
  readonly world: World;
  match: BrHost;
  /** Ce qui s'est passé depuis la dernière lecture. */
  events: BrEvent[];
  /** Place du joueur qui tient la page (-1 : la page regarde). */
  slot: number;
  /** Annonce un événement tout de suite. */
  hazard(kind: number, roll?: number): void;
  /** Passe tout de suite sur un autre terrain. */
  move(arena: string): Promise<void>;
  /** Fait avancer le match et la page de `ticks` soixantièmes de seconde. */
  play(ticks: number): Promise<void>;
  close(): Promise<void>;
}

export async function stickStage(browser: Browser, arena: string, names: string[], o: { width?: number; height?: number; settings?: object; quality?: string; player?: Link; robots?: boolean | ((world: World) => number[]); rounds?: number; terrains?: string; seed?: number } = {}): Promise<StickStage> {
  const dir = mkdtempSync(join(tmpdir(), "tripot-stick-"));
  const invites = new InviteStore(dir);
  const srv = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "apps/client/dist" }, process.cwd()), invites);
  const base = `http://127.0.0.1:${(await srv.listen()).port}`;
  const host = await BotClient.join(inviteLink(base, invites.create("scène", "admin").token), names[0]!);
  await host.act({ t: "room.create", game: "thestick" });
  await host.act({ t: "room.settings", settings: { arena, lives: 9, ...o.settings } as never });
  const bots = await Promise.all(names.slice(1, o.player ? -1 : undefined).map((n) => BotClient.join(inviteLink(base, invites.create(n).token), n, 0, `${base}/#salon=${host.room!.salon}`)));
  const code = host.room!.code;
  const page = await (await browser.newContext({ viewport: { width: o.width ?? 1280, height: o.height ?? 720 }, locale: "fr-FR" })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await page.addInitScript((q) => localStorage.setItem("tripot.qualite", q), o.quality ?? "haute");
  await installClock(page);
  page.setDefaultTimeout(120_000);
  page.on("pageerror", (e) => console.error("page :", e.stack ?? e.message));
  const enter = async (link: string, name: string) => {
    await page.goto(link.replace("/#", "/?debug#"));
    await page.fill("#pseudo", name);
    await page.fill("#mot-de-passe", PASSWORD);
    await page.keyboard.press("Enter");
    // Le mot de bienvenue n'attend qu'à l'accueil, pas quand on arrive par le lien d'une salle.
    if (!link.includes("salon=")) await page.locator("button:has-text(\"C'est parti\")").dispatchEvent("click");
  };
  if (o.player) {
    await enter(`${inviteLink(base, invites.create(names.at(-1)!).token)}&salon=${host.room!.salon}`, names.at(-1)!);
    await page.locator("text=Je suis prêt").first().dispatchEvent("click");
  }
  await host.until(() => host.room!.players.length === names.length && host.room!.players.every((p) => p.host || p.ready), 30_000);
  await host.act({ t: "room.start" });
  if (!o.player) {
    // La caméra est un observateur : on voit tout le monde de la même façon.
    await enter(inviteLink(base, invites.create("caméra", "admin").token), "Caméra");
    await page.locator("button:has-text('Administration')").waitFor();
    const cam = [...srv.lobby.sessions.values()].find((s) => s.name === "Caméra")!;
    srv.lobby.apply(cam, { t: "room.watch", id: cam.lastActionId + 1, code });
  }
  await page.locator(".stick-score").nth(names.length - 1).waitFor({ timeout: 60_000 });
  const room = srv.lobby.rooms.get(code)!;
  // Un match tout neuf : celui du salon a déjà commencé sans la caméra.
  const old = room.state as BrHost;
  const match = new BrHost(old.world.fighters.map(({ id, name, color }) => ({ id, name, color })), { ...old.world.settings, arena, rounds: o.rounds ?? 9, terrains: o.terrains }, o.seed ?? 5);
  match.round = old.round + 1;
  room.state = match;
  let { world } = match;
  // Le serveur ne fait plus avancer ce match : c'est la caméra qui tient l'horloge.
  room.paused = true;
  host.close();
  for (const b of bots) b.close();
  const slot = o.player ? world.fighters.findIndex((f) => f.name === names.at(-1)) : -1;
  await page.evaluate((tapped) => {
    document.querySelector(".pause-veil")?.remove();
    const w = window as unknown as { __sent: number[][]; __stickTap?: (b: Uint8Array) => void };
    w.__sent = [];
    if (tapped) w.__stickTap = (b) => void w.__sent.push([...b]);
  }, slot >= 0);
  const show = () => page.evaluate((v) => (window as unknown as { __thestick: { show(v: unknown): void } }).__thestick.show(v), theStickGame.realtime!.view(match, "") as never);
  await show();
  await freeze(page);
  const keys = world.fighters.map(() => 0);
  // Hasard rejouable : une bonne scène se retrouve par son numéro.
  let dice = (o.seed ?? 5) * 7919 + 1;
  const random = () => (dice = (dice * 48271) % 2147483647) / 2147483647;
  const minds = world.fighters.map((_, k) => ({ random, greed: k / 4, caution: 0.75 }));
  const past: RobotView[] = [];
  // Après les numéros déjà utilisés par les robots connectés.
  let seq = 20_000;
  const events: BrEvent[] = [];
  let turned = false;
  const tick = (): Uint8Array | null => {
    const view: RobotView = { arena: world.arena, tick: world.tick, solids: envAt(arenaOf(world), world.hazard, world.tick, world.wheel, world.cracks).solids, cracks: [...world.cracks], hazard: world.hazard, fighters: world.fighters.map((f) => ({ ...f })), items: world.items.map((i) => ({ ...i })), friends: () => false };
    past.push(view);
    if (past.length > 12) past.shift();
    seq++;
    const script = typeof o.robots === "function" ? o.robots(world) : [];
    world.fighters.forEach((f, k) => {
      if (k === slot) return;
      if (typeof o.robots === "function") keys[k] = script[k] ?? 0;
      else if (o.robots === false) keys[k] = 0;
      else keys[k] = f.act === Act.Dead ? 0 : robotKeys({ ...past[0]!, solids: view.solids, fighters: past[0]!.fighters.map((o, j) => (j === k ? f : o)) }, k, keys[k]!, minds[k]!);
      match.input(f.id, encodeInputPacket({ round: match.round, ackSnap: 0xffff, viewTick: world.tick, inputs: [{ seq, buttons: keys[k]! }] }));
    });
    events.push(...match.step());
    if (match.turned) {
      // Manche finie, ou suivante : la page l'apprend comme du vrai serveur.
      world = match.world;
      past.length = 0;
      turned = true;
    }
    return match.hasFreshSnapshot ? match.snapshotFor(slot < 0 ? "caméra" : world.fighters[slot]!.id) : null;
  };
  /** Paquets en route, dans l'ordre comme sur TCP : une perte est renvoyée et retient tout ce qui la suit. */
  let now = 0;
  const wire = () => {
    const list: { at: number; bytes: number[] }[] = [];
    let last = 0;
    return {
      post(bytes: number[]) {
        const { rtt, jitter = 0, loss = 0 } = o.player!;
        let at = now + rtt / 2 + (Math.random() * 2 - 1) * jitter;
        if (Math.random() < loss) at += Math.max(60, rtt) + 40;
        list.push({ at: (last = Math.max(at, last)), bytes });
      },
      due: () => list.splice(0, list.findIndex((p) => p.at > now) < 0 ? list.length : list.findIndex((p) => p.at > now)).map((p) => p.bytes),
    };
  };
  const [up, down] = [wire(), wire()];
  const feed = (list: number[][]) => page.evaluate((l) => l.forEach((b) => (window as unknown as { __thestick: { feed(b: number[]): void } }).__thestick.feed(b)), list);
  return {
    page,
    get world() {
      return match.world;
    },
    match,
    hazard(kind, roll = 1) {
      world.hazard = { kind, from: world.tick, roll };
      world.hazardHits = [];
    },
    events,
    slot,
    async move(to) {
      world = match.world = createWorld(match.world.fighters.map(({ id, name, color }) => ({ id, name, color })), { ...match.world.settings, arena: to }, match.round * 97 + 13);
      match.round++;
      // Ce que le serveur fait entre deux manches.
      const inner = match as unknown as { remotes: Map<string, object>; history: Map<number, unknown>; current: unknown; since: number };
      for (const r of inner.remotes.values()) Object.assign(r, { queue: [], views: [], late: 0, away: false, fresh: 0, owed: 0, silent: 0, lastQueued: 0, ackSnap: 0xffff, started: false });
      inner.history.clear();
      inner.current = null;
      inner.since = 0;
      past.length = 0;
      await show();
    },
    async play(ticks) {
      if (slot >= 0) {
        for (let k = 0; k < ticks; k++) {
          now += 1000 / 60;
          await step(page, 1000 / 60);
          for (const b of await page.evaluate(() => (window as unknown as { __sent: number[][] }).__sent.splice(0))) up.post(b);
          for (const b of up.due()) match.input(world.fighters[slot]!.id, new Uint8Array(b));
          const snap = tick();
          if (turned) (turned = false), await show();
          if (snap) down.post([...snap]);
          const list = down.due();
          if (list.length) await feed(list);
        }
        return;
      }
      for (let k = 0; k < ticks; k += 2) {
        // Deux ticks, un snapshot : la cadence du vrai serveur.
        const [a, b] = [tick(), tick()];
        if (turned) (turned = false), await show();
        const snap = b ?? a;
        if (snap) await feed([[...snap]]);
        await step(page, 1000 / 30);
      }
    },
    async close() {
      await page.context().close();
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
