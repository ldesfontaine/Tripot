import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JourDePaie } from "../../packages/shared/src/index.ts";
import { loadConfig } from "../../apps/server/src/config.js";
import { InviteStore, inviteLink } from "../../apps/server/src/invites.js";
import { createTripotServer } from "../../apps/server/src/server.js";

/* Le client de playtest, lancé comme le ferait un agent, face à de vrais serveurs. */

const run = promisify(execFile);
const scratch = mkdtempSync(join(tmpdir(), "tripot-cli-"));
const bundle = join(scratch, "cli.mjs");
const cli = async (...args: string[]) => (await run(process.execPath, [bundle, ...args], { env: { ...process.env, TMPDIR: scratch } })).stdout.trim();

// Un seul fichier compilé d'avance : chaque commande démarre en une fraction de seconde.
beforeAll(async () => {
  const banner = "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);";
  await run("apps/server/node_modules/.bin/esbuild", ["scripts/playtest/cli.ts", "--bundle", "--platform=node", "--format=esm", `--banner:js=${banner}`, `--outfile=${bundle}`]);
});

async function server(port = 0, dir = mkdtempSync(join(scratch, "data-"))) {
  const config = loadConfig({ TRIPOT_PORT: String(port), TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "none" }, dir);
  const invites = new InviteStore(dir);
  const srv = createTripotServer(config, invites);
  const url = `http://127.0.0.1:${(await srv.listen()).port}`;
  return { srv, url, dir, invites };
}

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("client de playtest", () => {
  it("survit à une coupure du serveur, reprend sa place, enchaîne deux parties et cohabite avec un autre serveur", async () => {
    const one = await server();
    const two = await server();
    const link = (s: typeof one) => inviteLink(s.url, s.invites.create("hôte", "host").token);
    // Même nom sur deux serveurs : chaque commande va au bon.
    const [hostOne] = await Promise.all([cli("serve", "requin", "--invite", link(one), "--url", one.url), cli("serve", "requin", "--invite", link(two), "--url", two.url)]);
    expect(hostOne).toMatch(/aucun salon/);
    await expect(cli("do", "requin", "etat")).rejects.toThrow(/plusieurs serveurs/);
    const created = await cli("do", "requin", "salon creer monoflop Table", "--url", one.url);
    const salon = /(http\S+#salon=[\w-]+)/.exec(created)![1]!;
    expect(await cli("do", "requin", "etat", "--url", two.url)).toMatch(/aucun salon/);

    // Un lien de salle ne suffit pas : il faut d'abord un compte.
    await expect(cli("serve", "bob", "--salon", salon, "--url", one.url)).rejects.toThrow(/pas de compte/);
    await cli("serve", "bob", "--invite", inviteLink(one.url, one.invites.create("bob").token), "--salon", salon, "--url", one.url);
    await cli("do", "bob", "pret");
    expect(await cli("do", "requin", "lancer-partie", "--url", one.url)).toBe("ok");
    expect(await cli("do", "requin", "case citrons", "--url", one.url)).toMatch(/Baie des Citrons.*\n.*loyers.*\n.*chantiers.*\n.*région Les Baies/);
    expect(await cli("do", "requin", "case cafat", "--url", one.url)).toMatch(/Paie 150 F par bien possédé/);
    // Un maître du jeu observe, avec sa propre invitation.
    await cli("serve", "mj", "--invite", inviteLink(one.url, one.invites.create("mj", "admin").token), "--url", one.url);
    const code = [...one.srv.lobby.rooms][0]![0];
    expect(await cli("do", "mj", `observer ${code}`)).toBe("ok");

    // Serveur arrêté puis relancé sur le même port : la session revient seule, à la même place.
    const port = Number(new URL(one.url).port);
    await one.srv.close();
    await new Promise((r) => setTimeout(r, 1500));
    const back = await server(port, one.dir);
    await expect.poll(() => cli("do", "bob", "etat"), { timeout: 15_000, interval: 300 }).toMatch(/partie en pause/);
    expect(await cli("do", "bob", "journal 5")).toMatch(/reconnecté/);
    // En pause : on le dit, et l'hôte relance. L'observateur a gardé sa place et suit la suite.
    expect(await cli("do", "bob", "actions")).toMatch(/^Partie en pause : requin peut la reprendre/);
    await expect.poll(() => cli("do", "requin", "actions", "--url", one.url), { timeout: 15_000, interval: 300 }).toMatch(/reprendre/);
    await expect.poll(() => cli("do", "mj", "etat"), { timeout: 15_000, interval: 300 }).toMatch(/observateurs : mj/);
    expect(await cli("do", "requin", "reprendre", "--url", one.url)).toBe("ok");
    const turn = /\(TOI\)/.test(await cli("do", "bob", "etat")) ? "bob" : "requin";
    expect(await cli("do", turn, "jouer lancer", "--url", one.url)).toBe("ok");
    expect(await cli("do", "mj", "journal 5")).toMatch(new RegExp(`${turn} (fait|arrive)`));

    // Fin de partie : retour au salon, puis une deuxième partie avec les mêmes joueurs.
    expect(await cli("do", "requin", "salon retour", "--url", one.url)).toBe("ok");
    await cli("do", "bob", "pret");
    expect(await cli("do", "requin", "lancer-partie", "--url", one.url)).toBe("ok");
    expect(await cli("do", "bob", "etat")).toMatch(/partie en cours/);

    // Calendrier : règle d'une case, échéance d'inactivité, et une attente qui ne rend la main qu'à son tour.
    expect(await cli("do", "requin", "salon retour", "--url", one.url)).toBe("ok");
    const [, room] = [...back.srv.lobby.rooms][0]!;
    const ana = [...back.srv.lobby.sessions.values()].find((s) => s.id === room.hostId)!;
    back.srv.lobby.apply(ana, { t: "room.game", id: ana.lastActionId + 1, game: "jour-de-paie" });
    back.srv.lobby.apply(ana, { t: "room.settings", id: ana.lastActionId + 1, settings: { idleSec: 45 } });
    await cli("do", "bob", "pret");
    back.srv.lobby.apply(ana, { t: "room.start", id: ana.lastActionId + 1 });
    expect(await cli("do", "bob", "case 8")).toMatch(/le 8, Caisse électorale : /);
    const state = await cli("do", "bob", "etat");
    expect(state).toMatch(/Ta case : /);
    expect(state).toMatch(/tour automatique dans \d+ s/);
    const second = /c'est à bob/i.test(state) ? "requin" : "bob";
    const wait = cli("do", second, "attendre 20", "--url", one.url);
    expect(await Promise.race([wait, new Promise((r) => setTimeout(() => r("attend encore"), 1500))])).toBe("attend encore");
    // Joué côté serveur : le client de l'hôte, piloté ci-dessus dans son dos, a un numéro d'action de retard. Une affaire ou une
    // assurance se refuse, puis le tour passe tout seul.
    const game = () => [...back.srv.lobby.rooms.values()][0]!.state as JourDePaie.JState;
    const who = back.srv.lobby.sessions.get(game().players[game().turn]!.id)!;
    for (let k = 0; k < 6 && game().players[game().turn]!.id === who.id; k++) expect(back.srv.lobby.apply(who, { t: "game.move", id: who.lastActionId + 1, move: JourDePaie.autoMove(game(), who.id)! })).toBeNull();
    expect(await wait).toMatch(new RegExp(`c'est à ${second}`, "i"));

    await Promise.all([cli("stop", "mj"), cli("stop", "bob"), cli("stop", "requin", "--url", one.url), cli("stop", "requin", "--url", two.url)]);
    await Promise.all([back.srv.close(), two.srv.close()]);
  }, 60_000);
});
