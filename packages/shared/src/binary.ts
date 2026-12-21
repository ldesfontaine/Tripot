/*
 * Codec binaire du canal temps réel (TheStick). Little-endian, quantifié.
 */

export const BinOp = {
  Input: 1,
  Snapshot: 2,
} as const;

export class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(capacity = 64) {
    this.buf = new Uint8Array(capacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.pos + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): this {
    this.ensure(1);
    this.view.setUint8(this.pos, v);
    this.pos += 1;
    return this;
  }
  u16(v: number): this {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
    return this;
  }
  i16(v: number): this {
    this.ensure(2);
    this.view.setInt16(this.pos, v, true);
    this.pos += 2;
    return this;
  }
  u32(v: number): this {
    this.ensure(4);
    this.view.setUint32(this.pos, v, true);
    this.pos += 4;
    return this;
  }
  /** Entier non signé à longueur variable (LEB128), 1 octet si < 128. */
  varuint(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new RangeError("varuint hors bornes");
    do {
      let byte = v & 0x7f;
      v >>>= 7;
      if (v !== 0) byte |= 0x80;
      this.u8(byte);
    } while (v !== 0);
    return this;
  }

  /** Entier signé (zigzag + LEB128) : petit en valeur absolue = peu d'octets. */
  svar(v: number): this {
    const n = Math.max(-0x3fffffff, Math.min(0x3fffffff, Math.round(v)));
    return this.varuint(n >= 0 ? n * 2 : -n * 2 - 1);
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

export class ByteReader {
  private view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private need(n: number): void {
    if (this.pos + n > this.buf.byteLength) throw new RangeError("paquet tronqué");
  }

  u8(): number {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  i16(): number {
    this.need(2);
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  varuint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      if (shift > 28) throw new RangeError("varuint trop long");
      const byte = this.u8();
      result += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7;
    }
  }

  svar(): number {
    const z = this.varuint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }

  get remaining(): number {
    return this.buf.byteLength - this.pos;
  }
}

/** Quantifie un angle (radians) sur 16 bits signés. Précision ≈ 0,0001 rad. */
export function quantizeAngle(rad: number): number {
  const wrapped = Math.atan2(Math.sin(rad), Math.cos(rad));
  return Math.round((wrapped / Math.PI) * 32767);
}
export function dequantizeAngle(q: number): number {
  return (q / 32767) * Math.PI;
}

/** Bits des boutons d'input (TheStick). */
export const Btn = {
  Left: 1 << 0,
  Right: 1 << 1,
  Jump: 1 << 2,
  Down: 1 << 3,
  /** Frapper (ou charger l'arc tant qu'on le tient). */
  Attack: 1 << 4,
  /** Viser vers le haut (frappe haute). */
  Up: 1 << 5,
  /** Ramasser / lancer l'objet tenu. */
  Use: 1 << 6,
} as const;

export interface StickInput {
  /** Numéro de séquence (u16, boucle). */
  seq: number;
  /** Tick client estimé côté serveur, pour la compensation de lag. */
  tick: number;
  buttons: number;
  aim: number;
}

/** Paquet d'input : 1 + 2 + varuint + 1 + 2 ≈ 8-10 octets (vs ~70 en JSON). */
export function encodeStickInput(input: StickInput): Uint8Array {
  return new ByteWriter(12)
    .u8(BinOp.Input)
    .u16(input.seq & 0xffff)
    .varuint(input.tick)
    .u8(input.buttons & 0xff)
    .i16(quantizeAngle(input.aim))
    .finish();
}

export function decodeStickInput(data: Uint8Array): StickInput | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== BinOp.Input) return null;
    const seq = r.u16();
    const tick = r.varuint();
    const buttons = r.u8();
    const aim = dequantizeAngle(r.i16());
    if (r.remaining !== 0) return null;
    return { seq, tick, buttons, aim };
  } catch {
    return null;
  }
}
