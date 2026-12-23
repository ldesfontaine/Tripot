import { z } from "zod";
import { SIZE } from "./board.js";

const TileIdx = z.number().int().min(0).max(SIZE - 1);
export const OfferSchema = z.strictObject({
  cash: z.number().int().min(0).max(1_000_000),
  tiles: z.array(TileIdx).max(SIZE).refine((a) => new Set(a).size === a.length, "doublon"),
  /** Bons de sortie du Camp Est. */
  exits: z.number().int().min(0).max(20),
});
const PlayerId = z.string().min(1).max(32);
const TradeId = z.number().int().min(1).max(1_000_000);

/** Coups possibles. Le serveur valide la forme ici, puis la légalité dans le moteur. */
export const MonoFlopMoveSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("roll") }),
  z.strictObject({ k: z.literal("buy") }),
  z.strictObject({ k: z.literal("decline") }),
  /** `tile` : où poser la maison mise en vente, si elle est gagnée. */
  z.strictObject({ k: z.literal("bid"), amount: z.number().int().min(1).max(1_000_000), tile: TileIdx.optional() }),
  /** `all` : ne rien vouloir non plus des autres biens du joueur ruiné. */
  z.strictObject({ k: z.literal("pass"), all: z.boolean().optional() }),
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("bail") }),
  z.strictObject({ k: z.literal("exit") }),
  z.strictObject({ k: z.literal("build"), tile: TileIdx }),
  z.strictObject({ k: z.literal("sell"), tile: TileIdx }),
  /** Vend d'un coup tous les bâtiments de la région de ce terrain. */
  z.strictObject({ k: z.literal("raze"), tile: TileIdx }),
  z.strictObject({ k: z.literal("pledge"), tile: TileIdx }),
  z.strictObject({ k: z.literal("redeem"), tile: TileIdx }),
  z.strictObject({ k: z.literal("pay") }),
  /** Vend et hypothèque ce qu'il faut (voir coverPlan), puis paie. */
  z.strictObject({ k: z.literal("cover") }),
  z.strictObject({ k: z.literal("bankrupt") }),
  z.strictObject({ k: z.literal("propose"), to: PlayerId, give: OfferSchema, get: OfferSchema }),
  z.strictObject({ k: z.literal("accept"), trade: TradeId }),
  z.strictObject({ k: z.literal("reject"), trade: TradeId }),
  z.strictObject({ k: z.literal("cancel"), trade: TradeId }),
]);

export type MonoFlopMove = z.infer<typeof MonoFlopMoveSchema>;
export type Offer = z.infer<typeof OfferSchema>;
