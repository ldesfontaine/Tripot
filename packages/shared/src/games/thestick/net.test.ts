import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import "./flat-ground.js";
import { BrClient, BrHost, SNAPSHOT_EVERY, TICK_MS, decodeInputPacket, decodeSnapshot, encodeInputPacket, encodeSnapshot, quantize, type QF } from "./net.js";
import { measure } from "./bench.js";
import { MAX_REWIND_TICKS, createWorld, stopFor } from "./sim.js";

const PLAYERS = [
  { id: "a", name: "Ana", color: 1 },
  { id: "b", name: "Bob", color: 2 },
];
const SETTINGS = { mode: "ffa" as const, lives: 3, roundSec: 180, items: false, arena: "banc" };

describe("codec : inputs", () => {
  it("fait l'aller-retour d'un paquet d'inputs redondant", () => {
    const pkt = { round: 3, ackSnap: 42, viewTick: 1234, inputs: [1, 2, 3, 4].map((seq) => ({ seq, buttons: Btn.Right | Btn.Attack })) };
    const bytes = encodeInputPacket(pkt);
    expect(bytes.length).toBeLessThanOrEqual(20);
    expect(decodeInputPacket(bytes)).toEqual(pkt);
  });

  it("rejette les paquets corrompus", () => {
    const good = encodeInputPacket({ ackSnap: 1, viewTick: 1, inputs: [{ seq: 1, buttons: 0 }] });
    expect(decodeInputPacket(good.slice(0, -1))).toBeNull();
    expect(decodeInputPacket(new Uint8Array([1, 0, 0, 0, 0]))).toBeNull(); // 0 input
    expect(decodeInputPacket(new Uint8Array([9]))).toBeNull();
  });
});

describe("codec : snapshots delta", () => {
  const w = createWorld(PLAYERS, SETTINGS, 1);
  const full = (fighters: QF[], id: number, baseId = 0xffff) => ({ id, baseId, tick: 10, ackSeq: 7, late: 0, ticksLeft: 100, winner: -1, hazard: null, wheel: 0, fighters, items: [], events: [] });

  it("encode un état complet, puis seulement ce qui change", () => {
    const base = w.fighters.map(quantize);
    const fullBytes = encodeSnapshot(full(base, 1), null);
    const moved = base.map((q) => [...q]);
    moved[0]![0]! += 40; // A a bougé, B non
    const deltaBytes = encodeSnapshot(full(moved, 2, 1), base);
    expect(deltaBytes.length).toBeLessThan(fullBytes.length / 2);
    const store = new Map<number, QF[]>([[1, base]]);
    const dec = decodeSnapshot(deltaBytes, (id) => store.get(id));
    expect(dec).not.toBe("nobase");
    expect((dec as { fighters: QF[] }).fighters).toEqual(moved);
  });

  it("signale une base inconnue (le client redemande un état complet)", () => {
    const base = w.fighters.map(quantize);
    expect(decodeSnapshot(encodeSnapshot(full(base, 3, 2), base), () => undefined)).toBe("nobase");
  });

  it("transporte objets, projectiles et événements", () => {
    const base = w.fighters.map(quantize);
    const bytes = encodeSnapshot(
      { ...full(base, 4), items: [{ id: 9, kind: 101, sub: 40, by: 2, x: 812.25, y: 300.5, vx: -300, vy: 12, a: 0, va: 0 }], events: [{ e: "fire", p: 0, power: 80 }, { e: "boom", x: 10, y: -4 }, { e: "slip", p: 1 }] },
      null,
    );
    const dec = decodeSnapshot(bytes, () => undefined) as Exclude<ReturnType<typeof decodeSnapshot>, "nobase" | null>;
    expect(dec.items).toEqual([{ id: 9, kind: 101, sub: 40, by: 2, x: 812.25, y: 300.5, vx: -300, vy: 12, a: 0, va: 0 }]);
    expect(dec.events.map((e) => e.e)).toEqual(["fire", "boom", "slip"]);
  });
});

/**
 * Banc réseau virtuel : un serveur, deux clients, latence + gigue par lien (ordre conservé,
 * comme TCP), horloge simulée. Chaque client envoie ses inputs à 60 Hz et prédit son bonhomme.
 */
function bench(oneWayMs: number, jitterMs: number, seed = 1) {
  let rnd = seed;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const host = new BrHost(PLAYERS, SETTINGS, 7);
  const clients = [new BrClient(0, "banc"), new BrClient(1, "banc")];
  type Msg = { at: number; run: () => void };
  const links: { q: Msg[]; last: number }[] = Array.from({ length: 4 }, () => ({ q: [], last: 0 }));
  let now = 0;
  /** Panne en cours, jusqu'à cet instant : « gel » retient tout puis le livre d'un coup, « coupure » le perd, « page » arrête l'onglet. */
  const fault = { kind: "" as "" | "gel" | "coupure" | "page", until: 0 };
  const sendOn = (link: number, run: () => void) => {
    const l = links[link]!;
    const down = link % 2 === 0 && now < fault.until;
    if (down && fault.kind === "coupure") return;
    const at = Math.max(l.last, (down && fault.kind === "gel" ? fault.until : now) + oneWayMs + (random() * 2 - 1) * jitterMs);
    l.last = at;
    l.q.push({ at, run });
  };
  const buttons = [0, 0];
  let serverAcc = 0;
  const step = () => {
    now += TICK_MS;
    for (const l of links) while (l.q[0] && l.q[0].at <= now) l.q.shift()!.run();
    clients.forEach((c, k) => {
      if (k === 0 && fault.kind === "page" && now < fault.until) return;
      const pkt = c.tickInput(buttons[k]!, now);
      sendOn(k, () => host.input(PLAYERS[k]!.id, pkt));
    });
    serverAcc += TICK_MS;
    while (serverAcc >= TICK_MS - 1e-9) {
      serverAcc -= TICK_MS;
      host.step();
      if (host.hasFreshSnapshot) {
        clients.forEach((c, k) => {
          const snap = host.snapshotFor(PLAYERS[k]!.id)!;
          sendOn(2 + k, () => c.onSnapshot(snap, now));
        });
      }
    }
    clients.forEach((c) => c.decay(TICK_MS));
  };
  /** Place les bonshommes sur le toit, entre les deux cheminées (terrain dégagé). */
  const openGround = () => {
    host.world.fighters[0]!.x = 620;
    host.world.fighters[1]!.x = 1000;
  };
  return { host, clients, buttons, fault, step, openGround, run: (n: number) => Array.from({ length: n }, step), now: () => now };
}

describe("netcode : prédiction, réconciliation, interpolation (150 ms de RTT, gigue 20 ms)", () => {
  it("le bonhomme local réagit à l'image même où l'on appuie, avant tout retour serveur", () => {
    const b = bench(75, 20);
    b.run(150); // atterrissage + horloges calées
    const me = b.clients[0]!;
    const x0 = me.local!.x;
    const server0 = b.host.world.fighters[0]!.x;
    b.buttons[0] = Btn.Right;
    b.step();
    expect(me.local!.x).toBeGreaterThan(x0); // prédit tout de suite
    expect(b.host.world.fighters[0]!.x).toBe(server0); // le serveur n'a encore rien reçu
  });

  it("converge vers l'état serveur une fois l'action finie (erreur < 1 px)", () => {
    const b = bench(75, 20);
    b.openGround();
    b.run(150);
    b.buttons[0] = Btn.Right;
    b.run(30);
    b.buttons[0] = Btn.Jump | Btn.Left;
    b.run(12);
    b.buttons[0] = 0;
    b.run(90);
    const me = b.clients[0]!;
    const srv = b.host.world.fighters[0]!;
    expect(Math.abs(me.local!.x - srv.x)).toBeLessThan(1);
    expect(Math.abs(me.local!.y - srv.y)).toBeLessThan(1);
    // Les corrections de prédiction restent petites malgré la gigue.
    expect(Math.max(...me.corrections.slice(10))).toBeLessThan(40);
  });

  it("interpole l'adversaire sans saut en arrière ni téléportation", () => {
    const b = bench(75, 20, 3);
    b.openGround();
    b.run(150);
    b.buttons[0] = Btn.Right;
    const seen: number[] = [];
    for (let k = 0; k < 120; k++) {
      b.step();
      const r = b.clients[1]!.render(b.now())!;
      seen.push(r.fighters[0]!.x);
    }
    const moving = seen.slice(30);
    for (let k = 1; k < moving.length; k++) {
      expect(moving[k]!).toBeGreaterThanOrEqual(moving[k - 1]! - 0.01); // jamais en arrière
      expect(moving[k]! - moving[k - 1]!).toBeLessThan(430 * (TICK_MS / 1000) * 2.5); // pas de saut
    }
    expect(moving.at(-1)! - moving[0]!).toBeGreaterThan(200);
  });

  it("affiche l'adversaire dans le passé d'un tampon adapté à la gigue", () => {
    const calm = bench(75, 0);
    const shaky = bench(75, 40);
    calm.run(300);
    shaky.run(300);
    expect(calm.clients[1]!.interpTicks()).toBeGreaterThanOrEqual(SNAPSHOT_EVERY * 2);
    expect(shaky.clients[1]!.interpTicks()).toBeGreaterThan(calm.clients[1]!.interpTicks());
  });

  it("transmet au serveur le tick vu à l'écran, borné pour la compensation de latence", () => {
    const back = (oneWay: number) => {
      const b = bench(oneWay, 20);
      b.run(300);
      return b.host.world.tick - b.host.world.fighters[0]!.viewTick;
    };
    expect(back(150)).toBeLessThanOrEqual(MAX_REWIND_TICKS + 3); // à 300 ms d'aller-retour, tout ou presque est compensé
    expect(back(250)).toBeGreaterThan(MAX_REWIND_TICKS); // au-delà, le client voit plus loin en arrière…
    expect(back(250)).toBeLessThanOrEqual(60); // … mais le serveur borne ce qu'il accepte
  });

  it("supporte les inputs redondants et dupliqués sans en jouer deux fois", () => {
    const host = new BrHost(PLAYERS, SETTINGS, 7);
    const pkt = encodeInputPacket({ ackSnap: 0xffff, viewTick: 0, inputs: [1, 2, 3].map((seq) => ({ seq, buttons: Btn.Right })) });
    host.input("a", pkt);
    host.input("a", pkt);
    for (let k = 0; k < 5; k++) host.step();
    expect(host.world.fighters[0]!.lastSeq).toBe(3);
    expect(host.input("a", new Uint8Array([1, 2]))).toBe(false);
    expect(host.input("inconnu", pkt)).toBe(false);
  });

  it("envoie des snapshots delta compacts : moins de 60 octets par snapshot en jeu", () => {
    const b = bench(75, 20);
    b.openGround();
    b.run(150);
    b.buttons[0] = Btn.Right;
    b.buttons[1] = Btn.Left;
    const sizes: number[] = [];
    for (let k = 0; k < 60; k++) {
      b.step();
      if (b.host.hasFreshSnapshot) sizes.push(b.host.snapshotFor("a")!.length);
    }
    const avg = sizes.reduce((a, s) => a + s, 0) / sizes.length;
    expect(avg).toBeLessThan(60);
  });
});

describe("un coup vu n'est pas un coup compté", () => {
  /** Le premier est au contact du second et frappe ; `refuse` : le serveur, lui, sait l'autre protégé. */
  const blow = (refuse: boolean) => {
    const b = bench(40, 0);
    b.openGround();
    b.run(100);
    const [a, v] = b.host.world.fighters;
    Object.assign(a!, { x: 700, vx: 0, face: 1, inv: 0 });
    Object.assign(v!, { x: 745, vx: 0, inv: 0, dmg: 90 });
    b.run(60);
    if (refuse) v!.inv = 200;
    b.buttons[0] = Btn.Attack;
    const me = b.clients[0]!;
    let [seen, granted, wait] = [0, 0, 0];
    for (let k = 0; k < 40; k++) {
      b.run(1);
      // L'écran consomme les deux listes à chaque image.
      me.render(b.now());
      if (me.touches.splice(0).length) seen = k + 1;
      const ok = me.granted.splice(0);
      if (ok.length) (granted += ok.length), (wait = k + 1 - seen);
    }
    return { seen, granted, wait };
  };

  it("accordé : la nouvelle arrive pendant que les deux sont encore figés", () => {
    const r = blow(false);
    expect(r.seen).toBeGreaterThan(0);
    expect(r.granted).toBe(1);
    expect(r.wait).toBeLessThan(stopFor(1300));
  });

  it("refusé : l'écran a montré le contact, mais rien n'autorise le grand effet", () => {
    const r = blow(true);
    expect(r.seen).toBeGreaterThan(0);
    expect(r.granted).toBe(0);
  });
});

describe("revenir en pleine manche", () => {
  // Page rechargée ou autre navigateur : la page repart de zéro, le serveur se souvient des gestes d'avant.
  it("une page neuve reprend le bonhomme en main tout de suite", () => {
    const b = bench(40, 5);
    b.openGround();
    b.run(400);
    b.clients[0] = new BrClient(0, "banc");
    b.run(40);
    const x0 = b.host.world.fighters[0]!.x;
    b.buttons[0] = Btn.Right;
    b.run(30);
    expect(b.host.world.fighters[0]!.x).toBeGreaterThan(x0 + 40);
  });

  // Absent N secondes, on restait figé N secondes de plus au retour.
  it.each([
    ["page neuve", true, false],
    ["page neuve qui reçoit l'état du jeu avant d'envoyer son premier geste", true, true],
    ["même page, connexion rétablie", false, false],
  ])("%s après une longue absence : il bouge aussitôt", (_, fresh, hears) => {
    const host = new BrHost(PLAYERS, { ...SETTINGS, roundSec: 600 }, 7);
    let me = new BrClient(0, "banc");
    let now = 0;
    const step = (buttons: number, here = true) => {
      now += TICK_MS;
      const pkt = me.tickInput(buttons, now);
      if (here) host.input("a", pkt);
      host.step();
      if (here && host.hasFreshSnapshot) me.onSnapshot(host.snapshotFor("a")!, now);
    };
    for (let k = 0; k < 300; k++) step(0);
    host.world.fighters[0]!.x = 620;
    for (let round = 0; round < 2; round++) {
      for (let k = 0; k < 400; k++) step(0, false);
      if (fresh) me = new BrClient(0, "banc");
      if (hears) {
        do host.step();
        while (!host.hasFreshSnapshot);
        me.onSnapshot(host.snapshotFor("a")!, now);
      }
      for (let k = 0; k < 30; k++) step(0);
      const x0 = host.world.fighters[0]!.x;
      for (let k = 0; k < 20; k++) step(round ? Btn.Left : Btn.Right);
      expect(Math.abs(host.world.fighters[0]!.x - x0)).toBeGreaterThan(40);
      expect(Math.abs(me.local!.x - host.world.fighters[0]!.x)).toBeLessThan(60);
    }
  });
});

describe("revenir après une panne de réseau", () => {
  // Le lien du premier joueur se fige, se coupe, ou son onglet s'arrête ; il doit retrouver son bonhomme.
  // 300 ms : trop court pour qu'on joue sans lui, mais le retard ne doit pas rester pour autant.
  const cases = (["gel", "coupure", "page"] as const).flatMap((kind) => [300, 500, 1000, 2000].flatMap((ms) => [0, 200, 300].map((rtt) => [kind, ms, rtt] as const)));
  it.each(cases)("%s de %i ms, à %i ms d'aller-retour : le contrôle revient en moins d'une demi-seconde", (kind, ms, rtt) => {
    const b = bench(rtt / 2, rtt ? 8 : 0);
    b.openGround();
    b.run(120);
    const me = b.host.world.fighters[0]!;
    b.buttons[0] = Btn.Left;
    b.run(20);
    b.buttons[0] = 0;
    Object.assign(b.fault, { kind, until: b.now() + ms });
    b.run(Math.round(ms / TICK_MS));
    // Un geste neuf, au moment où le réseau revient.
    b.buttons[0] = Btn.Right;
    let back = 0;
    while (back < 240 && !(me.vx > 200 && me.prevButtons === Btn.Right)) b.run(1), back++;
    expect(back * TICK_MS).toBeLessThan(500);
    // Et il le garde : chaque changement de sens est suivi, sans retard qui s'installe.
    b.run(60);
    b.buttons[0] = Btn.Left;
    let turn = 0;
    while (turn < 240 && me.prevButtons !== Btn.Left) b.run(1), turn++;
    expect(turn * TICK_MS).toBeLessThan(rtt / 2 + 110);
    // Ce qu'il voit de lui et ce qu'en sait le serveur se rejoignent.
    b.buttons[0] = 0;
    b.run(60);
    expect(Math.abs(b.clients[0]!.local!.x - me.x)).toBeLessThan(2);
  });
});

describe("ce que ressent le joueur, pertes comprises (combats de robots)", () => {
  // Mesures complètes : pnpm netcode:stick.
  it.each([[0, 0, 0], [80, 8, 0.01], [150, 15, 0.02], [250, 25, 0.02], [300, 20, 0.02]])("aller-retour %i ms, gigue %i, pertes %f : ni recul chez soi, ni saut chez l'autre", (rtt, jitter, loss) => {
    let [seen, counted, leaps] = [0, 0, 0];
    for (const arena of ["toits", "roue", "cirque", "chantier", "hotel"]) {
      const q = measure({ rtt, jitter, loss }, arena, 25, 3);
      expect(q.hits).toBeGreaterThan(3);
      expect(q.median).toBeLessThan(0.5);
      expect(q.p95).toBeLessThan(2);
      expect(q.snaps).toBeLessThanOrEqual(6);
      // Un paquet perdu à 300 ms laisse un trou de plus d'un tiers de seconde : l'autre finit par glisser.
      expect(q.jumps).toBeLessThanOrEqual(rtt >= 300 ? 18 : rtt > 200 ? 13 : 5);
      seen += q.seen;
      counted += q.counted;
      leaps += q.leaps / 5;
    }
    // Un coup que mon écran montre doit compter, sauf si l'autre m'avait touché avant ou si un paquet s'est perdu.
    expect(counted / seen).toBeGreaterThan(rtt >= 300 ? 0.45 : rtt > 200 ? 0.5 : rtt > 100 ? 0.6 : 0.7);
    expect(leaps).toBeLessThan(rtt > 200 ? 4 : 2);
  }, 120_000);
});
