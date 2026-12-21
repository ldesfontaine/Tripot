import { describe, expect, it } from "vitest";
import { Btn, ByteReader, ByteWriter, decodeStickInput, dequantizeAngle, encodeStickInput, quantizeAngle } from "./binary.js";

describe("ByteWriter / ByteReader", () => {
  it("fait l'aller-retour des types de base", () => {
    const buf = new ByteWriter(2).u8(255).u16(65535).i16(-1234).u32(4_000_000_000).varuint(300).varuint(0).finish();
    const r = new ByteReader(buf);
    expect([r.u8(), r.u16(), r.i16(), r.u32(), r.varuint(), r.varuint()]).toEqual([255, 65535, -1234, 4_000_000_000, 300, 0]);
    expect(r.remaining).toBe(0);
  });

  it("encode les petits varuint sur 1 octet", () => {
    expect(new ByteWriter().varuint(127).finish().length).toBe(1);
    expect(new ByteWriter().varuint(128).finish().length).toBe(2);
  });

  it("lève sur un paquet tronqué", () => {
    expect(() => new ByteReader(new Uint8Array([1])).u16()).toThrow(RangeError);
  });
});

describe("paquet d'input stickman", () => {
  it("fait l'aller-retour et reste compact", () => {
    const input = { seq: 513, tick: 123_456, buttons: Btn.Left | Btn.Jump | Btn.Attack, aim: 1.2345 };
    const bytes = encodeStickInput(input);
    expect(bytes.length).toBeLessThanOrEqual(10);
    const out = decodeStickInput(bytes);
    expect(out).not.toBeNull();
    expect(out?.seq).toBe(513);
    expect(out?.tick).toBe(123_456);
    expect(out?.buttons).toBe(input.buttons);
    expect(out?.aim).toBeCloseTo(1.2345, 3);
  });

  it("rejette les paquets corrompus au lieu de lever", () => {
    expect(decodeStickInput(new Uint8Array([]))).toBeNull();
    expect(decodeStickInput(new Uint8Array([99, 0, 0]))).toBeNull();
    const good = encodeStickInput({ seq: 1, tick: 1, buttons: 0, aim: 0 });
    expect(decodeStickInput(good.slice(0, -1))).toBeNull();
    expect(decodeStickInput(new Uint8Array([...good, 0]))).toBeNull();
  });

  it("quantifie les angles en les ramenant dans ]-π, π]", () => {
    expect(dequantizeAngle(quantizeAngle(Math.PI * 3))).toBeCloseTo(Math.PI, 3);
    expect(dequantizeAngle(quantizeAngle(-0.5))).toBeCloseTo(-0.5, 3);
  });
});
