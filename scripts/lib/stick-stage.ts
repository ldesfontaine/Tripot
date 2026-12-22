/*
 * Mise en scène de TheStick : un vrai serveur dans ce processus, des robots pour combattre, et la main
 * sur le monde du match (déclencher un événement, donner un objet). Pour les captures et les films.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { loadConfig } from "../../apps/server/src/config.ts";
import { InviteStore, inviteLink } from "../../apps/server/src/invites.ts";
import { createTripotServer } from "../../apps/server/src/server.ts";
import type { BrHost, World } from "../../packages/shared/src/index.ts";
import { BotClient } from "./bot-client.ts";

export interface StickStage {
  page: Page;
  world: World;
  /** Annonce un événement tout de suite. */
  hazard(kind: number, roll?: number): void;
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
  const bots = await Promise.all(names.slice(1).map((n) => BotClient.join(`${base}/#salon=${host.room!.salon}`, n)));
  const code = host.room!.code;
  const page = await (await browser.newContext({ viewport: { width: o.width ?? 1280, height: o.height ?? 720 } })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await host.until(() => host.room!.players.every((p) => p.host || p.ready), 10_000);
  await host.act({ t: "room.start" });
  // La caméra est un observateur : on voit tout le monde de la même façon.
  await page.goto(inviteLink(base, invites.create("caméra").token));
  await page.fill("input", "Caméra");
  await page.keyboard.press("Enter");
  await page.locator("button:has-text(\"C'est parti\")").dispatchEvent("click");
  await page.locator("button:has-text('Administration')").waitFor();
  const cam = [...srv.lobby.sessions.values()].find((s) => s.name === "Caméra")!;
  srv.lobby.apply(cam, { t: "room.watch", id: cam.lastActionId + 1, code });
  await page.locator(".stick-card").nth(names.length - 1).waitFor({ timeout: 30_000 });
  const world = (srv.lobby.rooms.get(code)!.state as BrHost).world;
  return {
    page,
    world,
    hazard(kind, roll = 1) {
      world.hazard = { kind, from: world.tick, roll };
      world.hazardHits = [];
    },
    async close() {
      host.close();
      for (const b of bots) b.close();
      await page.context().close();
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
