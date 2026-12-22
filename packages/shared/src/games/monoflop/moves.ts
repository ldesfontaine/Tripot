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
  /** level : acheter avec une case (1) ou une maison (2) déjà bâtie. */
  z.strictObject({ k: z.literal("buy"), level: z.number().int().min(0).max(2).optional() }),
  z.strictObject({ k: z.literal("decline") }),
  z.strictObject({ k: z.literal("bid"), amount: z.number().int().min(1).max(1_000_000) }),
  z.strictObject({ k: z.literal("pass") }),
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("bail") }),
  z.strictObject({ k: z.literal("exit") }),
  /** Place des Cocotiers : prendre le bus vers un de ses biens, ou rester. */
  z.strictObject({ k: z.literal("bus"), tile: TileIdx }),
  z.strictObject({ k: z.literal("stay") }),
  z.strictObject({ k: z.literal("build"), tile: TileIdx }),
  z.strictObject({ k: z.literal("sell"), tile: TileIdx }),
  z.strictObject({ k: z.literal("pledge"), tile: TileIdx }),
  z.strictObject({ k: z.literal("redeem"), tile: TileIdx }),
  z.strictObject({ k: z.literal("pay") }),
  /** Vend et met en gage ce qu'il faut (voir coverPlan), puis paie. */
  z.strictObject({ k: z.literal("cover") }),
  z.strictObject({ k: z.literal("bankrupt") }),
  z.strictObject({ k: z.literal("propose"), to: PlayerId, give: OfferSchema, get: OfferSchema }),
  z.strictObject({ k: z.literal("accept"), trade: TradeId }),
  z.strictObject({ k: z.literal("reject"), trade: TradeId }),
  z.strictObject({ k: z.literal("cancel"), trade: TradeId }),
]);

export type MonoFlopMove = z.infer<typeof MonoFlopMoveSchema>;
export type Offer = z.infer<typeof OfferSchema>;
