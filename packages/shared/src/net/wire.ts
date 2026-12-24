import { ByteReader, ByteWriter } from "../binary.js";
import { MAX_INPUTS } from "./limits.js";
import { readRows, writeRows, type Rows } from "./rows.js";

/** Au-delà, un numéro ne pourrait plus se réécrire : deux ans de jeu. */
const LAST = 0xffffffff;

/** Les deux seuls messages du temps réel : les commandes d'un joueur, et ce que le serveur lui montre. */

const OP_INPUT = 1;
const OP_SNAPSHOT = 2;

export interface InputCodec<In> {
  write(w: ByteWriter, i: In): void;
  /** Lève une erreur si la commande est impossible : elle vient du réseau. */
  read(r: ByteReader): In;
}
export interface Command<In> {
  /** Numéro du tick chez ce joueur. Un numéro sauté : il s'est arrêté, cette commande n'existera jamais. */
  seq: number;
  /** Tick que montrait son écran. */
  view: number;
  input: In;
}
export interface Packet<In> {
  /** Tiré à l'ouverture de la page, sur 32 bits : la numérotation repart avec elle. */
  page: number;
  /** Dernier instantané reçu, 0 : aucun. */
  ack: number;
  commands: Command<In>[];
}

export function writePacket<In>(codec: InputCodec<In>, p: Packet<In>): Uint8Array {
  const w = new ByteWriter(32).u8(OP_INPUT).varuint(p.page).varuint(p.ack).u8(p.commands.length);
  let [last, view] = [0, 0];
  for (const c of p.commands) {
    w.varuint(c.seq - last).svar(c.view - view);
    view = c.view;
    codec.write(w, c.input);
    last = c.seq;
  }
  return w.finish();
}

export function readPacket<In>(codec: InputCodec<In>, data: Uint8Array): Packet<In> | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== OP_INPUT) return null;
    const p: Packet<In> = { page: r.varuint(), ack: r.varuint(), commands: [] };
    const n = r.u8();
    if (n > MAX_INPUTS) return null;
    let [seq, view] = [0, 0];
    for (let k = 0; k < n; k++) {
      const step = r.varuint();
      if (!step) return null;
      seq += step;
      view += r.svar();
      if (view < 0) return null;
      p.commands.push({ seq, view, input: codec.read(r) });
    }
    return r.remaining === 0 && seq <= LAST ? p : null;
  } catch {
    return null;
  }
}

/** Ce qu'il faut voir ou entendre une fois. `soon` : un fait (un coup reçu), à dire dès l'arrivée, même en retard. */
export interface NetEvent {
  kind: number;
  who: number;
  data: readonly number[];
  soon?: boolean;
}
export interface Snapshot {
  tick: number;
  /** Dernière commande du destinataire que le serveur a jouée ou écartée. */
  done: number;
  /** Joueurs dont le serveur n'a plus de nouvelles, un bit chacun. */
  quiet: number;
  rows: Rows;
  events: { tick: number; event: NetEvent }[];
}

export function writeSnapshot(s: Snapshot, base: { tick: number; rows: Rows } | null): Uint8Array {
  const w = new ByteWriter(128).u8(OP_SNAPSHOT).varuint(s.tick).varuint(base ? base.tick : 0).varuint(s.done).varuint(s.quiet);
  writeRows(w, s.rows, base?.rows ?? []);
  w.u8(s.events.length);
  for (const { tick, event: e } of s.events) {
    w.varuint(s.tick - tick).u8(e.kind).svar(e.who).u8(e.data.length | (e.soon ? 0x80 : 0));
    for (const v of e.data) w.svar(v);
  }
  return w.finish();
}

/** null : illisible, ou établi sur un instantané que je n'ai plus ; il faut alors en demander un complet. */
export function readSnapshot(data: Uint8Array, baseOf: (tick: number) => Rows | undefined): Snapshot | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== OP_SNAPSHOT) return null;
    const tick = r.varuint();
    const from = r.varuint();
    const [done, quiet] = [r.varuint(), r.varuint()];
    const base = from ? baseOf(from) : [];
    if (!base) return null;
    const s: Snapshot = { tick, done, quiet, rows: readRows(r, base), events: [] };
    for (let k = r.u8(); k > 0; k--) {
      const at = tick - r.varuint();
      const [kind, who, head] = [r.u8(), r.svar(), r.u8()];
      s.events.push({ tick: at, event: { kind, who, data: Array.from({ length: head & 0x7f }, () => r.svar()), ...(head & 0x80 ? { soon: true } : {}) } });
    }
    return r.remaining === 0 ? s : null;
  } catch {
    return null;
  }
}
