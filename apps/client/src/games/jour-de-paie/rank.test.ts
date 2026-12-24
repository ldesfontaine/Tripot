import { describe, expect, it } from "vitest";
import { standing } from "./rank.js";

describe("ma place au score", () => {
  it("ne dépend pas de l'ordre de la table : à 1 500 chacun, personne n'est deuxième", () => {
    expect(standing([1500, 1500, 1500], 1500)).toBe("Tu es en tête ex æquo");
  });

  it("compte ceux qui ont strictement plus", () => {
    expect(standing([900, 1500, 1200], 1500)).toBe("Tu es en tête");
    expect(standing([900, 1500, 1200], 900)).toBe("Tu es 3e");
    expect(standing([2000, 1200, 1200, 800], 1200)).toBe("Tu es 2e ex æquo");
    expect(standing([2000, 1200, 1200, 800], 800)).toBe("Tu es 4e");
  });
});
