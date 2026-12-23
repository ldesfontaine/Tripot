import { z } from "zod";

const amount = z.number().int().min(1).max(1_000_000);

export const JourDePaieMoveSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("roll") }),
  /** Le 31, tout est réglé : au mois suivant. */
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("choose"), option: z.string().min(1).max(40) }),
  z.strictObject({ k: z.literal("vote"), for: z.string().min(1).max(32) }),
  z.strictObject({ k: z.literal("rps"), pick: z.enum(["pierre", "feuille", "ciseaux"]) }),
  /** Livret d'épargne. */
  z.strictObject({ k: z.literal("save"), amount }),
  z.strictObject({ k: z.literal("withdraw"), amount }),
  /** Un prêt, toujours du même montant. */
  z.strictObject({ k: z.literal("borrow") }),
  /** Rendre ce nombre de prêts, le jour de paye. */
  z.strictObject({ k: z.literal("repay"), loans: z.number().int().min(1).max(16) }),
  /** « En cas de besoin » : la mise. */
  z.strictObject({ k: z.literal("gamble"), amount }),
  /** À court le 31 : mettre une carte aux enchères (index dans ses transactions ou ses assurances). */
  z.strictObject({ k: z.literal("auction"), item: z.enum(["deal", "cover"]), index: z.number().int().min(0).max(99) }),
  z.strictObject({ k: z.literal("bid"), amount }),
  z.strictObject({ k: z.literal("pass") }),
  /** À court le 31, sans plus rien à vendre : se retirer plutôt que de tenter le dé. */
  z.strictObject({ k: z.literal("giveup") }),
]);
export type JourDePaieMove = z.infer<typeof JourDePaieMoveSchema>;
