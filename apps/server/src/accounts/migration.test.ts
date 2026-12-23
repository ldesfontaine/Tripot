import { execFile } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { MView } from "@tripot/shared";
import { describe, expect, it, vi } from "vitest";
import { Visitor, linkToken, login, signup } from "../../../../scripts/lib/account.js";
import { hashToken, hostLink, inviteLink } from "../invites.js";
import { GOOD, OTHER, Peer, bench, member, online } from "../test-kit.js";

// De vrais calculs scrypt : sur une machine chargée, chacun peut prendre plusieurs secondes.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/* Le passage des invitations aux comptes, sans laisser personne dehors. */

describe("migration depuis les invitations", () => {
  // Sans bloquer : le serveur vit dans ce processus. Figé plus de six secondes, il couperait la connexion gardée ouverte pendant que le test s'en sert.
  const cli = async (dir: string, ...args: string[]) => (await promisify(execFile)("apps/server/node_modules/.bin/tsx", ["apps/server/src/invite-cli.ts", ...args], { encoding: "utf8", env: { ...process.env, TRIPOT_DATA_DIR: dir } })).stdout;

  it("l'hôte, l'invité par lien personnel et l'invité par lien de salon retrouvent leur place en pleine partie", async () => {
    const own = await bench();
    const [ana, bob, cleo] = [member(own, "Ana", true), member(own, "Bob", true), member(own, "Cleo", true)];
    const peers = [await online(ana), await online(bob), await online(cleo)];
    peers[0]!.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await peers[0]!.next("room", (m) => m.room !== null);
    for (const p of peers.slice(1)) {
      p.send({ t: "room.join", id: 1, code: room!.code });
      p.send({ t: "room.ready", id: 2, ready: true });
      await p.next("ack", (m) => m.id === 2);
    }
    peers[0]!.send({ t: "room.start", id: 2 });
    const { players } = (await peers[0]!.next("game")).state as MView;
    const ids = ["Ana", "Bob", "Cleo"].map((n) => players.find((p) => p.name === n)!.id);

    // On remet les données comme les écrivait la 0.7.2.
    const old = { host: "ancien-jeton-hote-0001", bob: "ancien-jeton-bob-00001", resume: (k: number) => `ancien-jeton-de-place-${k}` };
    await own.restart(() => {
      const file = join(own.dir, "state.json");
      const s = JSON.parse(readFileSync(file, "utf8"));
      const names = ["Ana", "Bob", "Cleo"];
      const inviteIds = ["i-hote", "i-bob", `salon:${room!.code}`];
      s.v = 1;
      s.sessions = s.sessions.map(({ account: _a, client: _c, color: _k, ...x }: Record<string, unknown>) => {
        const k = names.indexOf(x.name as string);
        return { ...x, resumeHash: hashToken(old.resume(k)), inviteId: inviteIds[k] };
      });
      writeFileSync(file, JSON.stringify(s));
      const inv = (id: string, label: string, t: string) => ({ id, label, hash: hashToken(t), createdAt: "2026-01-01T00:00:00.000Z", revoked: false });
      writeFileSync(join(own.dir, "invites.json"), JSON.stringify({ invites: [inv("i-hote", "hôte", old.host), inv("i-bob", "Bob", old.bob)] }));
      for (const f of ["accounts.json", "logins.json"]) writeFileSync(join(own.dir, f), f === "accounts.json" ? '{"v":1,"accounts":[]}' : '{"v":1,"logins":[],"devices":[]}');
    });

    expect(readdirSync(join(own.dir, "avant-comptes")).sort()).toEqual(["invites.json", "state.json"]);
    // Rien ne se perd si le serveur redémarre encore avant que tout le monde soit revenu.
    await own.restart();
    const back: Visitor[] = [];
    for (const [k, token] of [old.host, old.bob, old.resume(2)].entries()) {
      const v = new Visitor(own.url);
      const name = ["Lucio", "Bob", "Cleo"][k]!;
      expect((await v.post("link", { token })).body).toEqual({ kind: "account", name: k ? name : "", host: k === 0 });
      expect((await v.post("signup", { token, name, password: GOOD, keep: true })).body).toMatchObject({ name, admin: k === 0 });
      back.push(v);
    }
    for (const [k, v] of back.entries()) {
      const p = new Peer(v);
      expect((await p.hello()).playerId).toBe(ids[k]);
      expect((await p.next("room")).room?.code).toBe(room!.code);
      p.ws.close();
    }
    // Les anciens liens ont servi : ils ne rouvrent rien.
    for (const token of [old.host, old.bob, old.resume(2), old.resume(0)]) expect((await new Visitor(own.url).post("link", { token })).status).toBe(410);
    await own.close();
  });

  it("premier démarrage : le lien d'hôte crée l'administrateur, et annule tous les autres liens d'hôte", async () => {
    const own = await bench();
    const spare = own.invites.create("hôte", "host").token;
    const { token } = hostLink(own.invites, undefined);
    const again = own.invites.create("hôte", "host").token;
    const v = new Visitor(own.url);
    expect((await v.session()).body).toEqual({ me: null, empty: true, guest: null });
    expect((await v.post("signup", { token, name: "Lucio", password: GOOD, keep: true })).body.admin).toBe(true);
    expect((await v.session()).body.empty).toBe(false);
    await own.restart();
    expect(readdirSync(own.dir)).not.toContain("avant-comptes");
    const w = new Visitor(own.url);
    for (const t of [spare, again]) expect((await w.post("link", { token: t })).status).toBe(410);
    await own.close();
  });

  it("la commande de secours rend la main à l'hôte, serveur allumé, même compte désactivé", async () => {
    const own = await bench();
    const v = await signup(inviteLink(own.url, own.invites.create("hôte", "host").token), "Lucio", GOOD);
    const p = await online(v);
    own.server.accounts.update(own.server.accounts.owner()!, { disabled: true });
    const token = linkToken(await cli(own.dir, "host"));
    const w = new Visitor(own.url);
    expect((await w.post("link", { token })).body).toEqual({ kind: "password", name: "Lucio", host: true });
    expect((await w.post("reset", { token, password: OTHER, keep: true })).body).toMatchObject({ name: "Lucio", admin: true });
    expect(await p.closed).toBe(4001);
    await login(own.url, "Lucio", OTHER);
    expect((await w.post("reset", { token, password: GOOD, keep: true })).status).toBe(410);
    await own.close();
  });
});
