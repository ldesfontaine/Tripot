import { describe, expect, it } from "vitest";
import { table } from "./carry-kit.js";

describe("les quatre jeux", () => {
  it("les quatre jeux voyagent ; changer de jeu garde les accords, pas le porteur d'une partie finie", async () => {
    const t = await table(2);
    t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
    await t.agree();
    for (const game of ["monoflop", "jour-de-paie", "theheist"] as const) {
      expect(t.act(t.people[0]!, { t: "room.game", game })).toBeNull();
      await t.settle();
      expect(t.view()).toMatchObject({ chosen: t.people[1]!.id, by: "" });
    }
    await t.start();
    expect(t.view()!.by).toBe(t.people[1]!.id);
  });
});
