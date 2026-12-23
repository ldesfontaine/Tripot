import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION } from "./constants.js";
import { isAction, parseClientMessage } from "./protocol.js";

const TOKEN = "A".repeat(43);
const ok = (m: unknown) => parseClientMessage(JSON.stringify(m));

describe("parseClientMessage", () => {
  it("accepte un hello, avec ou sans lien de salon", () => {
    expect(ok({ t: "hello", v: PROTOCOL_VERSION, client: TOKEN }).ok).toBe(true);
    expect(ok({ t: "hello", v: PROTOCOL_VERSION, client: TOKEN, salon: TOKEN }).ok).toBe(true);
    expect(ok({ t: "hello", v: PROTOCOL_VERSION })).toEqual({ ok: false, code: "bad_message" });
  });

  it("ne laisse personne dire qui il est : ni pseudo, ni invitation, ni compte", () => {
    for (const extra of [{ name: "Lucio" }, { invite: TOKEN }, { account: "x" }, { admin: true }]) expect(ok({ t: "hello", v: PROTOCOL_VERSION, client: TOKEN, ...extra }).ok).toBe(false);
  });

  it("transporte un coup de jeu opaque (validé ensuite par le jeu)", () => {
    expect(ok({ t: "game.move", id: 4, move: { k: "roll" } }).ok).toBe(true);
    expect(ok({ t: "game.move", id: 4 }).ok).toBe(false);
  });

  it("refuse une mauvaise version avec bad_version", () => {
    expect(ok({ t: "hello", v: PROTOCOL_VERSION + 1, client: TOKEN })).toEqual({ ok: false, code: "bad_version" });
    // Une page de la 0.7.2 restée ouverte : on lui dit de se recharger, sans lui faire oublier son invitation.
    expect(ok({ t: "hello", v: 3, invite: TOKEN, name: "Lulu" })).toEqual({ ok: false, code: "bad_version" });
  });

  it("refuse un jeton de salon mal formé", () => {
    expect(ok({ t: "hello", v: PROTOCOL_VERSION, client: TOKEN, salon: "court" }).ok).toBe(false);
    expect(ok({ t: "hello", v: PROTOCOL_VERSION, client: TOKEN, salon: "x".repeat(20) + "<script>" }).ok).toBe(false);
  });

  it("refuse le JSON invalide et les types inconnus", () => {
    expect(parseClientMessage("{nope")).toEqual({ ok: false, code: "bad_message" });
    expect(ok({ t: "admin.shutdown", id: 1 }).ok).toBe(false);
    expect(ok(null).ok).toBe(false);
    expect(ok([1, 2]).ok).toBe(false);
  });

  it("refuse les clés en trop (schémas stricts)", () => {
    expect(ok({ t: "room.ready", id: 1, ready: true, isHost: true }).ok).toBe(false);
    expect(ok({ t: "ping", n: 1, extra: 1 }).ok).toBe(false);
  });

  it("refuse les messages trop gros sans les parser", () => {
    expect(parseClientMessage(" ".repeat(MAX_MESSAGE_BYTES + 1))).toEqual({ ok: false, code: "bad_message" });
  });

  it("exige un id d'action entier positif", () => {
    expect(ok({ t: "room.leave", id: 0 }).ok).toBe(false);
    expect(ok({ t: "room.leave", id: 1.5 }).ok).toBe(false);
    expect(ok({ t: "room.leave" }).ok).toBe(false);
    expect(ok({ t: "room.leave", id: 3 }).ok).toBe(true);
  });

  it("valide les actions de salon", () => {
    expect(ok({ t: "room.create", id: 1, game: "monoflop" }).ok).toBe(true);
    expect(ok({ t: "room.create", id: 1, game: "echecs" }).ok).toBe(false);
    expect(ok({ t: "room.join", id: 2, code: "ABCDE" }).ok).toBe(true);
    expect(ok({ t: "room.join", id: 2, code: "A".repeat(50) }).ok).toBe(false);
    expect(ok({ t: "room.settings", id: 3, settings: { startingCash: 2000, auctions: false } }).ok).toBe(true);
  });

  it("borne la taille des patchs de paramètres", () => {
    const settings = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i]));
    expect(ok({ t: "room.settings", id: 3, settings }).ok).toBe(false);
    expect(ok({ t: "room.settings", id: 3, settings: { a: { nested: 1 } } }).ok).toBe(false);
    expect(ok({ t: "room.settings", id: 3, settings: { a: Infinity } }).ok).toBe(false);
  });

  it("distingue actions et messages de contrôle", () => {
    const r = ok({ t: "room.start", id: 9 });
    expect(r.ok && isAction(r.msg)).toBe(true);
    const p = ok({ t: "ping", n: 1 });
    expect(p.ok && isAction(p.msg)).toBe(false);
  });

  it("ne lève jamais, même sur une entrée hostile", () => {
    for (const raw of ["", "null", "1", '"x"', '{"t":{"$gt":""}}', '{"__proto__":{"t":"ping"}}']) {
      expect(() => parseClientMessage(raw)).not.toThrow();
      expect(parseClientMessage(raw).ok).toBe(false);
    }
  });
});
