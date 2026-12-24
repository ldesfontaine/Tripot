import { describe, expect, it } from "vitest";
import { ByteReader, ByteWriter } from "../binary.js";
import { newDisc, palets, type Keys } from "./bench/palets.js";
import { SpikeQueue, seeded, silenceEnd, type Spike } from "./bench/spikes.js";
import { NetClient, NetHost, TICK_MS, type NetRules } from "./index.js";
import { HOLD, LOST_MS, REWIND, SIGN_MS } from "./limits.js";
import { readRows, writeRows, type Rows } from "./rows.js";
import { readPacket, readSnapshot, writePacket, type Command } from "./wire.js";

const RIGHT: Keys = { dx: 1, dy: 0, push: false };
const PUSH: Keys = { dx: 0, dy: 0, push: true };
const IDLE: Keys = { dx: 0, dy: 0, push: false };

describe("tables d'entiers", () => {
  const send = (rows: Rows, base: Rows): Rows => {
    const w = new ByteWriter();
    writeRows(w, rows, base);
    return readRows(new ByteReader(w.finish()), base);
  };
  it("aller-retour : lignes changées, ajoutées, retirées, élargies, vides", () => {
    const random = seeded(3);
    let base: Rows = [];
    for (let k = 0; k < 300; k++) {
      const rows = Array.from({ length: Math.floor(random() * 8) }, (_, i) => (random() < 0.5 && base[i] ? base[i]! : Array.from({ length: Math.floor(random() * 32) }, () => Math.floor(random() * 2000 - 1000))));
      expect(send(rows, base)).toEqual(rows);
      base = rows;
    }
  });
  it("n'envoie rien de ce qui n'a pas changé", () => {
    const rows = [[1, 2, 3], [0, 0], []];
    const w = new ByteWriter();
    writeRows(w, rows, rows);
    expect(w.finish().length).toBe(2);
  });
});

describe("messages venus du réseau", () => {
  const good = writePacket(palets.input, { page: 1, ack: 7, commands: [{ seq: 5, view: 3, input: RIGHT }, { seq: 9, view: 6, input: PUSH }] });
  it("relit ce qu'il a écrit, numéros sautés compris", () => {
    expect(readPacket(palets.input, good)?.commands.map((c) => c.seq)).toEqual([5, 9]);
  });
  it("un numéro trop grand est refusé : accepté, il empêcherait d'écrire l'instantané, donc arrêterait la partie de tous", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const huge = (seq: number) => {
      const w = new ByteWriter().u8(1).u8(1).u8(0).u8(1);
      for (let v = seq; ; v = Math.floor(v / 128)) {
        w.u8((v % 128) | (v >= 128 ? 0x80 : 0));
        if (v < 128) break;
      }
      return w.u8(0).u8(5).finish();
    };
    expect(host.input("a", huge(0xffffffff))).toBe(true);
    expect(host.input("b", huge(0x100000000))).toBe(false);
    for (let t = 0; t < 200; t++) host.step(), expect(() => (host.snapshotFor("a"), host.snapshotFor("b"))).not.toThrow();
  });
  it("refuse sans jamais lever d'erreur : coupé, allongé, impossible, au hasard", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const random = seeded(8);
    expect(host.input("a", good.slice(0, -1))).toBe(false);
    expect(host.input("a", new Uint8Array([...good, 0]))).toBe(false);
    expect(host.input("inconnu", good)).toBe(false);
    for (let k = 0; k < 5000; k++) {
      const junk = Uint8Array.from({ length: Math.floor(random() * 40) }, () => random() * 256);
      if (junk.length) junk[0] = 1;
      expect(() => host.input("a", junk)).not.toThrow();
      expect(() => readSnapshot(junk, () => undefined)).not.toThrow();
      if (k % 50 === 0) expect(() => host.step()).not.toThrow();
    }
  });
});

/** Un joueur au lien réglable face à un serveur. `keys` : ce qu'il tient à ce tick. */
function solo(spikes: Spike[], seconds: number, rtt: number, keys: (now: number) => Keys, watch?: (now: number, net: NetClient<never, never, Keys>) => void) {
  const plays: { at: number; input: Keys; late: number }[] = [];
  let now = 0;
  const rules: typeof palets = { ...palets, play: (w, slot, i, when) => (slot === 0 && plays.push({ at: now, input: i, late: when.late }), palets.play(w, slot, i, when)) };
  const host = new NetHost(rules, newDisc(2), ["a", "b"]);
  const net = new NetClient(palets, 0, 1);
  const timers: { at: number; k: number; fn: () => void }[] = [];
  let order = 0;
  const link = (way: "up" | "down") => new SpikeQueue({ latencyMs: rtt / 2, jitterMs: 0, loss: 0 }, way, spikes, { now: () => now, random: seeded(1), setTimer: (fn, ms) => timers.push({ at: now + ms, k: order++, fn }) });
  const [up, down] = [link("up"), link("down")];
  let flood = 0;
  for (let t = 0; t < seconds * 60; t++) {
    now = t * TICK_MS;
    timers.sort((a, b) => a.at - b.at || a.k - b.k);
    let batch = 0;
    while (timers.length && timers[0]!.at <= now) timers.shift()!.fn(), batch++;
    flood = Math.max(flood, batch);
    watch?.(now, net as never);
    const bytes = net.tick(keys(now), now);
    if (bytes) up.push(() => expect(host.input("a", bytes)).toBe(true));
    host.step();
    const snap = down.down() ? null : host.snapshotFor("a");
    if (snap) down.push(() => net.receive(snap, now));
  }
  return { plays, host, net, flood, now };
}

describe("après un pic", () => {
  const cases = [100, 200, 300].flatMap((rtt) => [500, 1000, 2000, 10_000].flatMap((ms) => (["hold", "cut", "reset"] as const).map((kind) => ({ rtt, ms, kind }))));
  it.each(cases)("$kind de $ms ms à $rtt ms : contrôle rendu en moins d'une demi-seconde", ({ rtt, ms, kind }) => {
    const spike: Spike = { at: 4000, ms, kind, way: "both" };
    const end = silenceEnd(spike, rtt);
    // Il change de touche au retour : on cherche quand le serveur la joue.
    const { plays, flood, host, net, now } = solo([spike], end / 1000 + 3, rtt, (t) => (t < end ? { ...RIGHT, dx: Math.floor(t / 400) % 2 ? 1 : -1 } : { dx: 0, dy: Math.floor(t / 400) % 2 ? 1 : -1, push: false }));
    const first = plays.find((p) => p.input.dy !== 0)!;
    expect(first).toBeDefined();
    expect(first.at - end).toBeLessThan(500);
    // Et tout le monde est de nouveau d'accord.
    const me = net.image(now)!.me!;
    const real = host.world.list[0]!;
    expect(Math.hypot(me.x - real.x, me.y - real.y)).toBeLessThan(30 + rtt / 3);
    // Les deux sens ensemble ; le serveur expulse au-delà de 240 dans un seul.
    expect(flood).toBeLessThan(240);
  });

  it("prévient au bon moment : signe à 0,4 s, message à 1 s, et l'effet des coups attend dès 0,15 s", () => {
    const seen: { quiet: number; health: string; sure: boolean }[] = [];
    solo([{ at: 4000, ms: 3000, kind: "hold", way: "both" }], 7, 200, () => RIGHT, (now, net) => {
      const image = net.image(now);
      if (image && now > 4000) seen.push({ quiet: now - 4000, health: image.health, sure: image.sure });
    });
    const when = (ok: (s: (typeof seen)[0]) => boolean) => seen.find(ok)!.quiet;
    expect(Math.abs(when((s) => s.health === "retard") - SIGN_MS)).toBeLessThan(80);
    expect(Math.abs(when((s) => s.health === "coupé") - LOST_MS)).toBeLessThan(80);
    expect(when((s) => !s.sure)).toBeLessThan(230);
  });

  it("un fait se dit même en retard ; un effet passé, non", () => {
    const rules: typeof palets = { ...palets, events: (w) => (w.tick === 250 ? [{ kind: 1, who: 0, data: [], soon: true }, { kind: 2, who: 0, data: [] }] : []) };
    const host = new NetHost(rules, newDisc(1), ["a"]);
    const net = new NetClient(palets, 0, 1);
    const [held, seen] = [[] as Uint8Array[], [] as number[]];
    for (let t = 1; t < 420; t++) {
      const now = t * TICK_MS;
      const bytes = net.tick(IDLE, now);
      if (bytes) host.input("a", bytes);
      host.step();
      const snap = host.snapshotFor("a");
      if (snap) held.push(snap);
      if (t < 240 || t > 330) for (const s of held.splice(0)) net.receive(s, now);
      for (const e of net.image(now)?.events ?? []) seen.push(e.kind);
    }
    expect(seen).toEqual([1]);
  });

  it.each([100, 200, 300])("à %i ms, un gel d'une demi-seconde ne perd aucune commande", (rtt) => {
    for (const way of ["up", "down", "both"] as const)
      for (let ms = 100; ms <= 500; ms += 50) {
        const { plays, host } = solo([{ at: 4000, ms, kind: "hold", way }], 7, rtt, () => RIGHT);
        const r = (host as unknown as { remotes: Map<string, { done: number }> }).remotes.get("a")!;
        // Une par tick depuis la première, sans trou.
        expect(plays.filter((p) => p.input.dx === 1).length, `${way} ${ms} ms`).toBe(r.done);
      }
  });

  it("un geste trop vieux ne touche plus personne, le déplacement reste", () => {
    const { plays } = solo([{ at: 4000, ms: 1000, kind: "hold", way: "both" }], 7, 200, (t) => ({ dx: 1, dy: 0, push: t > 4050 && t < 4150 }));
    const old = plays.filter((p) => p.late > 30);
    expect(old.length).toBeGreaterThan(5);
    expect(old.every((p) => !p.input.push && p.input.dx === 1)).toBe(true);
  });
});

describe("face à un tricheur", () => {
  /** Il écrit ses paquets lui-même. */
  function forge(make: (tick: number) => { page?: number; commands: Command<Keys>[] } | null, ticks = 1200) {
    let [played, commands] = [0, 0];
    const backs: number[] = [];
    const log: number[] = [];
    const rules: NetRules<ReturnType<typeof newDisc>, never, Keys, number> = {
      ...(palets as never as NetRules<ReturnType<typeof newDisc>, never, Keys, number>),
      // La trace dit son tick : on lit directement jusqu'où il a pu remonter.
      trace: () => host.tick,
      play: (_w, slot, i, { seen }) => {
        if (slot) return;
        played++;
        log.push(host.tick);
        if (i.push || i.dx) commands++;
        const at = seen(1);
        if (at !== null) backs.push(host.tick - at);
      },
      rows: () => [],
    };
    const host = new NetHost(rules, newDisc(2), ["a", "b"]);
    for (let t = 0; t < ticks; t++) {
      const p = make(t);
      if (p) host.input("a", writePacket(palets.input, { page: p.page ?? 1, ack: 0, commands: p.commands }));
      host.step();
    }
    return { played, commands, log, back: Math.max(0, ...backs), ticks };
  }
  const run = (from: number, n: number, view: number): Command<Keys>[] => Array.from({ length: n }, (_, k) => ({ seq: from + k, view, input: PUSH }));

  it("n'avance jamais plus vite que le temps : inondation, coupures en boucle, pages neuves, numéros sautés", () => {
    let seq = 1;
    const flood = forge((t) => ({ commands: run((seq += 10) - 10, 10, t) }));
    expect(flood.played).toBeLessThanOrEqual(flood.ticks);
    seq = 1;
    // Une demi-seconde de silence, puis tout d'un coup, sans fin.
    const pulse = forge((t) => (t % 30 ? null : { commands: run((seq += 40) - 40, 40, t) }));
    expect(pulse.played).toBeLessThanOrEqual(pulse.ticks);
    seq = 1;
    const pages = forge((t) => ({ page: t + 1, commands: run(1, 20, t) }));
    expect(pages.played).toBeLessThanOrEqual(pages.ticks);
    seq = 1;
    const holes = forge((t) => ({ commands: run((seq += 1000) - 1000, 5, t) }));
    expect(holes.played).toBeLessThanOrEqual(holes.ticks);
  });

  it("couper en boucle ne rejoue qu'un retard limité", () => {
    let seq = 1;
    const cut = (period: number) => forge((t) => (t % period ? null : { commands: run((seq += period) - period, Math.min(64, period), t) }), 3600);
    // Le crédit revient en dix secondes : au long cours, le gros de la coupure est perdu pour lui.
    expect(cut(60).commands / 3600).toBeLessThan(0.3);
  });

  it("bloquer sa montée sans cesse ne donne ni vitesse, ni meilleur élan", () => {
    const blocked = (open: (t: number) => boolean) => {
      let seq = 1;
      let held = 0;
      return forge((t) => {
        held++;
        if (!open(t)) return null;
        const n = Math.min(64, held);
        seq += held;
        held = 0;
        return { commands: run(seq - n, n, t) };
      }, 3600);
    };
    /** Le plus de gestes joués d'affilée en `w` ticks, une fois la partie lancée. */
    const burst = (log: number[], w: number): number => log.reduce((most, t, i) => (t < 1200 ? most : Math.max(most, log.slice(i, i + 2.5 * w + 1).filter((u) => u < t + w).length)), 0);
    const random = seeded(7);
    const any = Array.from({ length: 12 }, () => {
      const line: boolean[] = [];
      while (line.length < 3600) line.push(...new Array<boolean>(Math.floor(random() * 45)).fill(false), ...new Array<boolean>(1 + Math.floor(random() ** 3 * 400)).fill(true));
      return (t: number) => line[t]!;
    });
    const loops = [12, 24, 30, 40].flatMap((gap) => [1, 8, 26, 60, 300].map((free) => (t: number) => t % (gap + free) >= gap));
    for (const open of [...loops, ...any]) {
      const { played, log } = blocked(open);
      expect(played).toBeLessThanOrEqual(3600);
      // Le compte plein, c'est une demi-seconde d'avance à reprendre, une fois toutes les dix secondes : 91 au pire, avec ou sans `trim`.
      expect(burst(log, 60)).toBeLessThanOrEqual(92);
      expect(burst(log, 30)).toBeLessThanOrEqual(62);
    }
  }, 30_000);

  it("un long silence ne se rattrape pas, et ne se met pas en réserve", () => {
    let seq = 1;
    // Une minute muette, puis deux commandes par tick.
    const mute = forge((t) => (t < 60 || t > 3660 ? { commands: run((seq += 2) - 2, 2, t) } : null), 7200);
    expect(mute.played).toBeLessThanOrEqual(mute.ticks);
    seq = 1;
    // Un trou de 49 ticks, dix secondes normales, puis tout ce qu'il peut.
    const bank = forge((t) => (t > 60 && t < 110 ? null : { commands: t < 710 ? run(seq++, 1, t) : run((seq += 3) - 3, 3, t) }), 760);
    expect(bank.log.filter((t) => t > 710).length).toBeLessThanOrEqual(50 + 5);
    seq = 1;
    // Le même, qui entretient sa réserve par un petit trou de temps en temps.
    const kept = forge((t) => ((t > 60 && t < 110) || (t < 3700 && t % 59 === 0) ? null : { commands: t < 3700 ? run(seq++, 1, t) : run((seq += 3) - 3, 3, t) }), 3740);
    expect(kept.log.filter((t) => t > 3700).length).toBeLessThanOrEqual(40 + 6 + 4);
    for (const period of [12, 16, 21, 30]) {
      seq = 1;
      const fed = forge((t) => ((t > 60 && t < 110) || (t < 3700 && t % period === 0) ? null : { commands: t < 3700 ? run(seq++, 1, t) : run((seq += 4) - 4, 4, t) }), 3720);
      expect(fed.log.filter((t) => t > 3700).length, `un trou tous les ${period} ticks`).toBeLessThanOrEqual(20 + 360 / period + 4);
    }
  });

  it("une commande de temps en temps ne le fait pas flotter hors du monde", () => {
    let seq = 1;
    const lazy = forge((t) => (t % 50 ? null : { commands: run((seq += 50) - 50, 1, t) }), 3000);
    // Il vit presque au rythme de tous : le monde agit sur lui.
    expect(lazy.played).toBeGreaterThan(2800);
  });

  it("un mensonge sur ce qu'il voyait ne remonte ni au-delà de la borne, ni en arrière, ni dans le futur", () => {
    let seq = 1;
    expect(forge(() => ({ commands: run(seq++, 1, 0) })).back).toBeLessThanOrEqual(REWIND);
    seq = 1;
    expect(forge(() => ({ commands: run(seq++, 1, 1e9) })).back).toBeLessThanOrEqual(1);
    seq = 1;
    // Il a vu le tick t : il ne peut plus prétendre voir t - 20 pour choisir la meilleure place.
    expect(forge((t) => ({ commands: run(seq++, 1, t % 2 ? t : Math.max(0, t - 20)) })).back).toBeLessThanOrEqual(3);
  });

  it("se taire le laisse sur place, puis soumis au monde : jamais intouchable", () => {
    const { plays } = solo([{ at: 2000, ms: 60_000, kind: "hold", way: "up" }], 8, 100, () => RIGHT);
    // Après la patience du serveur, ses pas reprennent, touches lâchées.
    const after = plays.filter((p) => p.at > 2000 + (HOLD + 12) * TICK_MS);
    expect(after.length).toBeGreaterThan(200);
    expect(after.every((p) => p.input.dx === 0)).toBe(true);
  });
});

describe("un joueur honnête sur une machine lente", () => {
  /** Une poussée par seconde ; rend la part de celles qui comptent, après le gel de l'onglet. */
  const counted = (rate: number, freeze: number): number => {
    let [now, ok, all] = [0, 0, 0];
    const rules: typeof palets = { ...palets, play: (w, slot, i, when) => (i.push && ok++, palets.play(w, slot, i, when)) };
    const host = new NetHost(rules, newDisc(1), ["a"]);
    const net = new NetClient(palets, 0, 1);
    let due = 0;
    for (let t = 0; t < 60 * 60; t++) {
      now = t * TICK_MS;
      const asleep = now > 5000 && now < 5000 + freeze;
      if (now >= due && !asleep) {
        due = Math.max(now, due + 1000 / rate);
        const push = Math.floor(now / 1000) !== Math.floor((now - 1000 / rate) / 1000);
        if (push && now > 5000 + freeze) all++;
        if (now <= 5000 + freeze) ok = 0;
        const bytes = net.tick({ dx: 0, dy: 0, push }, now);
        if (bytes) host.input("a", bytes);
      }
      host.step();
      const snap = host.snapshotFor("a");
      if (snap) net.receive(snap, now);
    }
    return ok / all;
  };
  it.each([[60, 0], [60, 1000], [60, 2000], [60, 20_000], [58, 0], [55, 0], [40, 0]])("%i ticks par seconde, onglet gelé %i ms : ses coups comptent", (rate, freeze) => {
    expect(counted(rate, freeze)).toBeGreaterThan(0.93);
  });

  it("après une pause du serveur, l'image se recale vite", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const net = new NetClient(palets, 0, 1);
    let paler = 0;
    for (let t = 0; t < 1200; t++) {
      const now = t * TICK_MS;
      const paused = t >= 300 && t < 900;
      if (!paused) {
        const bytes = net.tick(IDLE, now);
        if (bytes) host.input("a", bytes);
        host.step();
        const snap = host.snapshotFor("a");
        if (snap) net.receive(snap, now);
      }
      const image = net.image(now);
      if (image && t >= 900 && image.tick > host.tick) paler = t - 900;
    }
    expect(paler).toBeLessThan(150);
  });
});

describe("observateur et page rechargée", () => {
  it.each([300, 600])("à l'arrivée, à %i ms : l'attente du premier geste n'est pas un retard, ses coups comptent", (rtt) => {
    const { plays } = solo([], 6, rtt, () => PUSH);
    const own = plays.filter((p) => p.input.push);
    expect(own.length).toBeGreaterThan(200);
    expect(Math.max(...plays.slice(-own.length).map((p) => p.late))).toBeLessThan(8);
    // Dès le premier geste joué, plus aucun n'est privé de son effet.
    const first = plays.findIndex((p) => p.input.push);
    expect(plays.slice(first).every((p) => p.input.push)).toBe(true);
    expect(plays[first]!.at).toBeLessThan(2 * rtt + 300);
  });
  it("après une pause, l'horloge repart juste", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const net = new NetClient(palets, 0, 1);
    const pause = 300;
    for (let t = 1; t <= 900; t++) {
      const now = t * TICK_MS;
      if (t > 300 && t <= 300 + pause) continue;
      if (t === 301 + pause) {
        net.resume(now);
        expect(Math.abs(net.serverTick(now) - host.tick)).toBeLessThan(6);
      }
      const bytes = net.tick(IDLE, now);
      if (bytes) host.input("a", bytes);
      host.step();
      const snap = host.snapshotFor("a");
      if (snap) net.receive(snap, now);
      const image = net.image(now);
      if (t > 306 + pause) {
        expect(Math.abs(net.serverTick(now) - host.tick)).toBeLessThan(6);
        expect(image!.tick).toBeLessThanOrEqual(host.tick);
      }
    }
  });
  it("après une pause sur une ligne très lente, aucun geste ne perd son effet", () => {
    const random = seeded(5);
    const late: number[] = [];
    for (let shift = 0; shift < 30; shift++) {
      let clock = 0;
      const rules: typeof palets = { ...palets, play: (w, slot, i, when) => (slot === 0 && clock > 300 && late.push(when.late), palets.play(w, slot, i, when)) };
      const host = new NetHost(rules, newDisc(2), ["a", "b"]);
      const net = new NetClient(palets, 0, 1);
      /** 900 ms d'aller-retour : la pause elle-même s'apprend avec ce retard. */
      const lane = () => {
        const list: { at: number; go: () => void }[] = [];
        return {
          post: (go: () => void) => list.push({ at: Math.max(list.at(-1)?.at ?? 0, clock + 27 + random() * 2), go }),
          run: () => { while (list[0] && list[0].at <= clock) list.shift()!.go(); },
        };
      };
      const [up, down] = [lane(), lane()];
      let [stopped, told] = [false, false];
      for (clock = 1; clock <= 900; clock++) {
        const now = clock * TICK_MS;
        if (clock === 400 + shift) (stopped = true), down.post(() => (told = true));
        if (clock === 520 + shift) (stopped = false), down.post(() => ((told = false), net.resume(clock * TICK_MS)));
        up.run();
        if (!stopped) {
          host.step();
          const snap = host.snapshotFor("a");
          if (snap) down.post(() => net.receive(snap, clock * TICK_MS));
        }
        down.run();
        const bytes = told ? null : net.tick(PUSH, now);
        if (bytes) up.post(() => stopped || host.input("a", bytes));
      }
    }
    expect(Math.max(...late)).toBeLessThan(20);
  });
  it("onglet caché longtemps : les vieux faits ne sortent pas tous d'un coup", () => {
    const loud: typeof palets = { ...palets, events: () => [{ kind: 7, who: 0, data: [], soon: true }] };
    const host = new NetHost(loud, newDisc(2), ["a", "b"]);
    const watcher = new NetClient(palets, -1);
    const step = (t: number) => {
      host.step();
      const snap = host.snapshotFor("x");
      if (snap) watcher.receive(snap, t * TICK_MS);
    };
    for (let t = 1; t <= 3000; t++) step(t);
    expect(watcher.image(3000 * TICK_MS)!.events.length).toBeLessThanOrEqual(128);
    // Resté caché pendant que plus rien n'arrive : tout est périmé.
    for (let t = 3001; t <= 3010; t++) step(t);
    for (let t = 3011; t <= 3300; t++) host.step();
    const snap = host.snapshotFor("x");
    if (snap) watcher.receive(snap, 3300 * TICK_MS);
    expect(watcher.image(3300 * TICK_MS)!.events.length).toBeLessThan(10);
  });
  it("deux images demandées dans le désordre, à quelques millisecondes : personne ne disparaît", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const watcher = new NetClient(palets, -1);
    for (let t = 1; t <= 120; t++) {
      host.step();
      const bytes = host.snapshotFor("x");
      if (bytes) watcher.receive(bytes, t * TICK_MS);
      for (const now of [t * TICK_MS, t * TICK_MS - 5]) for (const m of watcher.image(now)?.movers ?? []) expect(Number.isFinite(m.x + m.y)).toBe(true);
    }
  });
  it("un inconnu reçoit la table complète et ne commande rien", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    const watcher = new NetClient(palets, -1);
    for (let t = 1; t <= 60; t++) {
      host.step();
      const bytes = host.snapshotFor("maître");
      if (bytes) watcher.receive(bytes, t * TICK_MS);
    }
    const image = watcher.image(60 * TICK_MS)!;
    expect(image.me).toBeNull();
    expect(image.movers).toHaveLength(2);
  });

  it("recharger la page : le joueur reprend la main aussitôt", () => {
    const host = new NetHost(palets, newDisc(2), ["a", "b"]);
    for (const page of [1, 2]) {
      const net = new NetClient(palets, 0, page);
      const x0 = host.world.list[0]!.x;
      for (let t = 0; t < 30; t++) {
        const now = host.tick * TICK_MS;
        const bytes = net.tick(page === 1 ? IDLE : { dx: -1, dy: 0, push: false }, now);
        if (bytes) host.input("a", bytes);
        host.step();
        const snap = host.snapshotFor("a");
        if (snap) net.receive(snap, now);
      }
      if (page === 2) expect(host.world.list[0]!.x).toBeLessThan(x0 - 40);
    }
  });
});
