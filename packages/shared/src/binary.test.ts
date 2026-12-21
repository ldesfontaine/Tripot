import { describe, expect, it } from "vitest";
import { ByteReader, ByteWriter } from "./binary.js";

describe("ByteWriter / ByteReader", () => {
  it("fait l'aller-retour des types de base et agrandit son tampon", () => {
    const buf = new ByteWriter(2).u8(255).u16(65535).varuint(300).varuint(0).varuint(0xffffffff).svar(-1234).svar(77).finish();
    const r = new ByteReader(buf);
    expect([r.u8(), r.u16(), r.varuint(), r.varuint(), r.varuint(), r.svar(), r.svar()]).toEqual([255, 65535, 300, 0, 0xffffffff, -1234, 77]);
    expect(r.remaining).toBe(0);
  });

  it("encode les petits varuint sur 1 octet", () => {
    expect(new ByteWriter().varuint(127).finish().length).toBe(1);
    expect(new ByteWriter().varuint(128).finish().length).toBe(2);
  });

  it("lève sur un paquet tronqué ou un varuint sans fin", () => {
    expect(() => new ByteReader(new Uint8Array([1])).u16()).toThrow(RangeError);
    expect(() => new ByteReader(new Uint8Array(8).fill(0xff)).varuint()).toThrow(RangeError);
    expect(() => new ByteWriter().varuint(-1)).toThrow(RangeError);
  });
});
