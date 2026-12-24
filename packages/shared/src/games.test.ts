import { describe, expect, it } from "vitest";
import { GAME_IDS, SETTINGS_FIELDS, SETTINGS_SCHEMAS, defaultSettings, parseSettings } from "./games.js";
import { normalizeRoomCode, sanitizeName } from "./names.js";

describe("paramètres de partie", () => {
  it("a des valeurs par défaut valides pour chaque jeu", () => {
    for (const id of GAME_IDS) expect(SETTINGS_SCHEMAS[id].safeParse(defaultSettings(id)).success).toBe(true);
  });

  it("fusionne un patch sur la base et valide les bornes", () => {
    const base = defaultSettings("monoflop");
    const r = parseSettings("monoflop", { startingCash: 3000 }, base);
    expect(r.ok && r.value.startingCash).toBe(3000);
    expect(r.ok && r.value.auctions).toBe(base.auctions);
    expect(parseSettings("monoflop", { startingCash: 10 }, base).ok).toBe(false);
    expect(parseSettings("monoflop", { startingCash: 1500.5 }, base).ok).toBe(false);
    expect(parseSettings("monoflop", { inconnu: 1 }, base).ok).toBe(false);
    expect(parseSettings("thestick", { arena: "lune" }, defaultSettings("thestick")).ok).toBe(false);
  });

  it("garde les descripteurs d'UI cohérents avec les schémas", () => {
    for (const id of GAME_IDS) {
      const base = defaultSettings(id);
      const keys = Object.keys(base).sort();
      expect(SETTINGS_FIELDS[id].map((f) => f.key).sort()).toEqual(keys);
      for (const f of SETTINGS_FIELDS[id]) {
        if (f.type !== "int") continue;
        expect(parseSettings(id, { [f.key]: f.min }, base).ok, `${id}.${f.key} min`).toBe(true);
        expect(parseSettings(id, { [f.key]: f.max }, base).ok, `${id}.${f.key} max`).toBe(true);
        expect(parseSettings(id, { [f.key]: f.max + f.step }, base).ok, `${id}.${f.key} > max`).toBe(false);
      }
    }
  });
});

describe("pseudos et codes", () => {
  it("normalise et valide les pseudos", () => {
    expect(sanitizeName("  Zoé   la  Terrible ")).toBe("Zoé la Terrible");
    expect(sanitizeName("a")).toBeNull();
    expect(sanitizeName("x".repeat(17))).toBeNull();
    expect(sanitizeName("<img src=x>")).toBeNull();
    expect(sanitizeName("bob\u202e")).toBeNull();
  });

  it("normalise les codes de salon", () => {
    expect(normalizeRoomCode("ab cd-e")).toBe("ABCDE");
    expect(normalizeRoomCode("ABCD0")).toBeNull(); // 0 exclu (ambigu)
    expect(normalizeRoomCode("ABCD")).toBeNull();
  });

  it("une salle de TheHeist gardée du temps des deux règles d'objets et des robots s'ouvre, avec tous ses autres réglages", () => {
    const base = defaultSettings("theheist");
    for (const objets of ["tous", "vrai"]) {
      const old = { ...base, map: "rue", rounds: 2, objets, robots: "peu" };
      expect(parseSettings("theheist", old)).toEqual({ ok: true, value: { ...base, map: "rue", rounds: 2 } });
      expect(parseSettings("theheist", { rounds: 3 }, old as typeof base)).toEqual({ ok: true, value: { ...base, map: "rue", rounds: 3 } });
    }
    expect(parseSettings("theheist", { ...base, inconnu: 1 }).ok).toBe(false);
    // Une salle pour une personne : on y joue à deux.
    expect(parseSettings("theheist", { ...base, maxPlayers: 1 })).toEqual({ ok: true, value: { ...base, maxPlayers: 2 } });
  });
});
