import { z } from "zod";

const amount = z.number().int().min(1).max(1_000_000);

export const JourDePaieMoveSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("roll") }),
  /** Le 31 : régler ses factures, et au mois suivant. */
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("choose"), option: z.string().min(1).max(40) }),
  /** Livret d'épargne. */
  z.strictObject({ k: z.literal("save"), amount }),
  z.strictObject({ k: z.literal("withdraw"), amount }),
  /** Un prêt, toujours du même montant. */
  z.strictObject({ k: z.literal("borrow") }),
  /** Rendre ce nombre de prêts, le jour de paye. */
  z.strictObject({ k: z.literal("repay"), loans: z.number().int().min(1).max(16) }),
  /** « Besoin d'argent ? » : la mise. */
  z.strictObject({ k: z.literal("gamble"), amount }),
  /** Trop de dettes le 31 : mettre une carte aux enchères (index dans ses acquisitions ou ses assurances). */
  z.strictObject({ k: z.literal("auction"), item: z.enum(["deal", "cover"]), index: z.number().int().min(0).max(99) }),
  z.strictObject({ k: z.literal("bid"), amount }),
  z.strictObject({ k: z.literal("pass") }),
  /** Loterie : le chiffre sur lequel on mise ; 0, on ne joue pas. */
  z.strictObject({ k: z.literal("pick"), n: z.number().int().min(0).max(6) }),
]);
export type JourDePaieMove = z.infer<typeof JourDePaieMoveSchema>;
