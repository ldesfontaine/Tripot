import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { orderDemotion, pendingDemotions } from "./demotions.js";
import { Peer, bench, member, online, openRoom, type Bench } from "./test-kit.js";

/* `invite demote` : la vraie commande, lancée à côté d'un vrai serveur. */

let b: Bench;
beforeEach(async () => {
  b = await bench();
  member(b, "Hote", true); // Le plus ancien administrateur : l'hôte.
});
afterEach(() => b.close());

const root = fileURLToPath(new URL("../../../", import.meta.url));
const cli = (...args: string[]): Promise<{ code: number; out: string }> =>
  new Promise((done) =>
    execFile(
      join(root, "node_modules/.bin/tsx"),
      [join(root, "apps/server/src/invite-cli.ts"), ...args],
      { env: { ...process.env, TRIPOT_DATA_DIR: b.dir } },
      (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr }),
    ),
  );

const account = (name: string) => b.server.accounts.named(name)!;
const open = () => (b.invites.reload(), b.invites.active().map((i) => i.label).sort());

describe("invite demote", () => {
  it("retire le rôle tout de suite : pages ouvertes, salle, liens créés, journal", { timeout: 30_000 }, async () => {
    const { host: deputy, room } = await openRoom(b, "Adjoint");
    member(b, "Adjoint", true);
    member(b, "Ami");
    deputy.send({ t: "admin.invite", id: 2, label: "admin de l'adjoint", admin: true });
    deputy.send({ t: "admin.invite", id: 3, label: "joueur de l'adjoint", admin: false });
    deputy.send({ t: "admin.reset", id: 4, account: account("Ami").id });
    await deputy.next("ack", (m) => m.id === 4);
    const host = await online(member(b, "Hote"));
    host.send({ t: "admin.invite", id: 1, label: "admin de l'hôte", admin: true });
    await host.next("ack", (m) => m.id === 1);
    b.invites.create("admin d'avant", "admin");
    b.invites.create("joueur d'avant", "player");
    b.invites.create("admin de la console", "admin", undefined, "console");

    const r = await cli("demote", "Adjoint");
    expect(r).toMatchObject({ code: 0 });
    expect(r.out).toContain("Adjoint n'est plus administrateur.");
    expect(r.out).toContain("Liens annulés : 4.");
    expect(open()).toEqual(["admin de l'hôte", "admin de la console", "joueur d'avant"]);
    expect(account("Adjoint").admin).toBe(false);
    expect(readFileSync(join(b.dir, "accounts.json"), "utf8")).toMatch(/"name": "Adjoint",[^}]*"admin": false/);
    expect(pendingDemotions(b.dir)).toEqual([]);
    expect(readFileSync(join(b.dir, "audit.log"), "utf8")).toContain("\"action\":\"rôle d'administrateur retiré\",\"target\":\"Adjoint\"");

    await deputy.closed;
    const again = new Peer(member(b, "Adjoint"));
    expect((await again.hello()).admin).toBe(false);
    const seen = (await again.next("room", (m) => m.room !== null)).room!;
    expect(seen.salon).toBe("");
    expect(b.server.lobby.rooms.get(room.code)!.hostId).toBe("");
    again.send({ t: "admin.invite", id: 10, label: "encore", admin: true });
    expect(await again.next("ack", (m) => m.id === 10)).toMatchObject({ ok: false, code: "not_admin" });
    again.send({ t: "room.start", id: 11 });
    expect(await again.next("ack", (m) => m.id === 11)).toMatchObject({ ok: false, code: "not_host" });
  });

  it("refuse l'hôte, un compte ordinaire et un pseudo inconnu", { timeout: 30_000 }, async () => {
    member(b, "Ami");
    for (const [name, why] of [["Hote", "compte d'hôte"], ["Ami", "n'est pas administrateur"], ["Personne", "Usage"]] as const) {
      const r = await cli("demote", name);
      expect(r.code).toBe(1);
      expect(r.out).toContain(why);
    }
    expect(account("Hote").admin).toBe(true);
    expect(pendingDemotions(b.dir)).toEqual([]);
  });

  it("serveur éteint : la demande attend et s'applique au démarrage", { timeout: 30_000 }, async () => {
    member(b, "Adjoint", true);
    await b.server.close();
    const r = await cli("demote", "Adjoint");
    expect(r.out).toContain("il le fera à son démarrage");
    expect((await cli("list")).out).toContain("Adjoint, retrait de l'administration en attente");
    await b.restart();
    expect(account("Adjoint").admin).toBe(false);
    expect(pendingDemotions(b.dir)).toEqual([]);
  });

  it("refuse une action d'administration envoyée avant le prochain passage du serveur", async () => {
    const deputy = await online(member(b, "Adjoint", true));
    orderDemotion(b.dir, account("Adjoint").id);
    deputy.send({ t: "admin.invite", id: 1, label: "trop tard", admin: true });
    await deputy.closed;
    expect(open()).toEqual([]);
    expect(account("Adjoint").admin).toBe(false);
  });

  it("ne retire jamais son rôle à l'hôte, même demandé dans le fichier", async () => {
    orderDemotion(b.dir, account("Hote").id);
    await vi.waitFor(() => expect(pendingDemotions(b.dir)).toEqual([]));
    expect(account("Hote").admin).toBe(true);
  });

  it("annule aussi un lien de mot de passe d'avant, dont l'auteur est inconnu", () => {
    member(b, "Adjoint", true);
    member(b, "Ami");
    const { token } = b.invites.create("Ami", "reset", account("Ami").id);
    expect(b.invites.revokeLinksOf(account("Adjoint").id)).toBe(1);
    expect(b.invites.verify(token)).toBeNull();
  });

  it("un retrait que le disque refuse n'empêche pas le suivant", async () => {
    member(b, "Un", true);
    member(b, "Deux", true);
    const blocked = join(b.dir, "accounts.json.tmp");
    mkdirSync(blocked);
    orderDemotion(b.dir, account("Un").id);
    orderDemotion(b.dir, account("Deux").id);
    await vi.waitFor(() => expect([account("Un").admin, account("Deux").admin]).toEqual([false, false]));
    // Rien n'est écrit : les demandes restent, puis passent dès que le disque le permet.
    expect(pendingDemotions(b.dir)).toHaveLength(2);
    rmSync(blocked, { recursive: true });
    await vi.waitFor(() => expect(pendingDemotions(b.dir)).toEqual([]));
    expect(readFileSync(join(b.dir, "accounts.json"), "utf8").match(/"admin": true/g)).toHaveLength(1);
  });

  it("coupure nette juste après, ou au milieu : il n'observe plus la salle au retour", async () => {
    const { room } = await openRoom(b, "Hote");
    const deputy = await online(member(b, "Adjoint", true));
    deputy.send({ t: "room.watch", id: 1, code: room.code });
    await deputy.next("ack");
    // La salle est sur le disque avec son observateur.
    await vi.waitFor(() => expect(readFileSync(join(b.dir, "state.json"), "utf8")).toMatch(/"spectators":\["/), { timeout: 3_000 });
    const before = readFileSync(join(b.dir, "state.json"));
    const id = account("Adjoint").id;
    orderDemotion(b.dir, id);
    await vi.waitFor(() => expect(pendingDemotions(b.dir)).toEqual([]), { interval: 5 });
    for (const midway of [false, true]) {
      // Copie du disque à cet instant : ce que retrouve un serveur coupé net.
      const dir = mkdtempSync(join(tmpdir(), "tripot-coupure-"));
      cpSync(b.dir, dir, { recursive: true });
      if (midway) {
        writeFileSync(join(dir, "state.json"), before);
        orderDemotion(dir, id);
      }
      const after = await bench({}, dir);
      try {
        const again = new Peer(member(after, "Adjoint"));
        expect((await again.hello()).admin).toBe(false);
        expect((await again.next("room")).room).toBeNull();
      } finally {
        await after.close();
      }
    }
  });
});
