import { z } from "zod";

const TileIdx = z.number().int().min(0).max(39);
export const OfferSchema = z.strictObject({
  cash: z.number().int().min(0).max(1_000_000),
  tiles: z.array(TileIdx).max(28).refine((a) => new Set(a).size === a.length, "doublon"),
  jailCards: z.number().int().min(0).max(2),
});
const PlayerId = z.string().min(1).max(32);
const TradeId = z.number().int().min(1).max(1_000_000);

/** Coups possibles. Le serveur valide la forme ici, puis la légalité dans le moteur. */
export const MonoFlopMoveSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("roll") }),
  /** houses : règle maison « acheter avec 1 ou 2 maisons d'un coup ». */
  z.strictObject({ k: z.literal("buy"), houses: z.number().int().min(0).max(2).optional() }),
  z.strictObject({ k: z.literal("decline") }),
  z.strictObject({ k: z.literal("bid"), amount: z.number().int().min(1).max(1_000_000) }),
  z.strictObject({ k: z.literal("pass") }),
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("jailPay") }),
  z.strictObject({ k: z.literal("jailCard") }),
  z.strictObject({ k: z.literal("build"), tile: TileIdx }),
  z.strictObject({ k: z.literal("sell"), tile: TileIdx }),
  z.strictObject({ k: z.literal("mortgage"), tile: TileIdx }),
  z.strictObject({ k: z.literal("unmortgage"), tile: TileIdx }),
  z.strictObject({ k: z.literal("pay") }),
  z.strictObject({ k: z.literal("bankrupt") }),
  z.strictObject({ k: z.literal("propose"), to: PlayerId, give: OfferSchema, get: OfferSchema }),
  z.strictObject({ k: z.literal("accept"), trade: TradeId }),
  z.strictObject({ k: z.literal("reject"), trade: TradeId }),
  z.strictObject({ k: z.literal("cancel"), trade: TradeId }),
]);

export type MonoFlopMove = z.infer<typeof MonoFlopMoveSchema>;
export type Offer = z.infer<typeof OfferSchema>;
