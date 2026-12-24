import { beforeEach, expect, it, vi } from "vitest";

/* Les touches de TheHeist, sans page : ce que l'écran des réglages en fait, et ce que le jeu en lit. */

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true });
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("document", { addEventListener() {} });
  vi.stubGlobal("navigator", { language: "fr-FR" });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
const load = async () => {
  const { Controls, heistKeys } = await import("./keys.js");
  return { game: new Controls(), book: heistKeys() };
};

it("une touche donnée à une autre action quitte la première, et l'écran sait laquelle ; « Valeurs par défaut » rend tout", async () => {
  const { game, book } = await load();
  expect(book.bind("duck", 0, "KeyE")).toBe("Interagir");
  expect([book.code("duck", 0), book.code("use", 0)]).toEqual(["KeyE", ""]);
  expect(game.actionOf("KeyE")).toBe("use");
  game.reload();
  expect(game.actionOf("KeyE")).toBe("duck");
  // Vider une case ne prend rien à personne.
  expect(book.bind("jump", 1, "")).toBeNull();
  book.reset();
  game.reload();
  expect(game.actionOf("KeyE")).toBe("use");
});

it("chaque action a sa ligne à l'écran, une seule fois", async () => {
  const { book } = await load();
  const ids = book.groups.flatMap((g) => g.actions.map((a) => a.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect([...ids].sort()).toEqual(["alt", "down", "drop", "duck", "jump", "left", "main", "plan", "right", "up", "use", "view", "walk"]);
});

it("maintenir ou basculer : un appui suffit, un second arrête, et sauter relève", async () => {
  const { game } = await load();
  const tap = (a: "duck" | "walk" | "jump") => (game.press(a, true), game.press(a, false), game.settle());
  tap("duck");
  expect(game.on("duck")).toBe(false);
  stored.set("tripot.theheist.accroupi", "basculer");
  game.reload();
  tap("duck");
  expect([game.on("duck"), game.on("walk")]).toEqual([true, false]);
  // Une touche gardée enfoncée se répète : elle ne bascule pas à chaque fois.
  game.press("duck", true);
  game.press("duck", true);
  expect(game.on("duck")).toBe(false);
  game.press("duck", false);
  tap("duck");
  tap("jump");
  expect(game.on("duck")).toBe(false);
  // Le réglage remis, plus rien ne reste enclenché.
  tap("duck");
  stored.delete("tripot.theheist.accroupi");
  game.reload();
  expect(game.on("duck")).toBe(false);
});
