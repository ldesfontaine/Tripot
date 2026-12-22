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
import { ARENAS, Act, encodeInputPacket, envAt, type BrHost, type World } from "../../packages/shared/src/index.ts";
import { robotKeys, type RobotView } from "../../packages/shared/src/games/thestick/robot.ts";
import { BotClient } from "./bot-client.ts";
import { PASSWORD } from "./harness.mjs";
import { freeze, installClock, step } from "./tape.mjs";

export interface StickStage {
  page: Page;
  world: World;
  /** Annonce un événement tout de suite. */
  hazard(kind: number, roll?: number): void;
  /** Fait avancer le match et la page de `ticks` soixantièmes de seconde. */
  play(ticks: number): Promise<void>;
  close(): Promise<void>;
}

export async function stickStage(browser: Browser, arena: string, names: string[], o: { width?: number; height?: number; settings?: object } = {}): Promise<StickStage> {
  const dir = mkdtempSync(join(tmpdir(), "tripot-stick-"));
  const invites = new InviteStore(dir);
  const srv = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "apps/client/dist" }, process.cwd()), invites);
  const base = `http://127.0.0.1:${(await srv.listen()).port}`;
  const host = await BotClient.join(inviteLink(base, invites.create("scène").token), names[0]!);
  await host.act({ t: "room.create", game: "thestick" });
  await host.act({ t: "room.settings", settings: { arena, lives: 9, ...o.settings } as never });
  const bots = await Promise.all(names.slice(1).map((n) => BotClient.join(inviteLink(base, invites.create(n).token), n, 0, `${base}/#salon=${host.room!.salon}`)));
  const code = host.room!.code;
  const page = await (await browser.newContext({ viewport: { width: o.width ?? 1280, height: o.height ?? 720 } })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installClock(page);
  await host.until(() => host.room!.players.every((p) => p.host || p.ready), 10_000);
  await host.act({ t: "room.start" });
  // La caméra est un observateur : on voit tout le monde de la même façon.
  await page.goto(inviteLink(base, invites.create("caméra", "admin").token).replace("/#", "/?debug#"));
  await page.fill("#pseudo", "Caméra");
  await page.fill("#mot-de-passe", PASSWORD);
  await page.keyboard.press("Enter");
  await page.locator("button:has-text(\"C'est parti\")").dispatchEvent("click");
  await page.locator("button:has-text('Administration')").waitFor();
  const cam = [...srv.lobby.sessions.values()].find((s) => s.name === "Caméra")!;
  srv.lobby.apply(cam, { t: "room.watch", id: cam.lastActionId + 1, code });
  await page.locator(".stick-card").nth(names.length - 1).waitFor({ timeout: 30_000 });
  const room = srv.lobby.rooms.get(code)!;
  const match = room.state as BrHost;
  const { world } = match;
  // Le serveur ne fait plus avancer ce match : c'est la caméra qui tient l'horloge.
  room.paused = true;
  host.close();
  for (const b of bots) b.close();
  await page.evaluate(() => document.querySelector(".pause-veil")!.remove());
  await freeze(page);
  const keys = world.fighters.map(() => 0);
  const minds = world.fighters.map((_, k) => ({ random: Math.random, greed: k / 4, caution: 0.75 }));
  const past: RobotView[] = [];
  // Après les numéros déjà utilisés par les robots connectés.
  let seq = 20_000;
  const tick = (): Uint8Array | null => {
    const view: RobotView = { arena, tick: world.tick, solids: envAt(ARENAS[arena]!, world.hazard, world.tick, world.wheel).solids, hazard: world.hazard, fighters: world.fighters.map((f) => ({ ...f })), items: world.items.map((i) => ({ ...i })), friends: () => false };
    past.push(view);
    if (past.length > 12) past.shift();
    seq++;
    world.fighters.forEach((f, k) => {
      keys[k] = f.act === Act.Dead ? 0 : robotKeys({ ...past[0]!, solids: view.solids, fighters: past[0]!.fighters.map((o, j) => (j === k ? f : o)) }, k, keys[k]!, minds[k]!);
      match.input(f.id, encodeInputPacket({ ackSnap: 0xffff, viewTick: world.tick, inputs: [{ seq, buttons: keys[k]! }] }));
    });
    match.step();
    return match.hasFreshSnapshot ? match.snapshotFor("caméra") : null;
  };
  return {
    page,
    world,
    hazard(kind, roll = 1) {
      world.hazard = { kind, from: world.tick, roll };
      world.hazardHits = [];
    },
    async play(ticks) {
      for (let k = 0; k < ticks; k += 2) {
        // Deux ticks, un snapshot : la cadence du vrai serveur.
        const [a, b] = [tick(), tick()];
        const snap = b ?? a;
        if (snap) await page.evaluate((b) => (window as unknown as { __thestick: { feed(b: number[]): void } }).__thestick.feed(b), [...snap]);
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
