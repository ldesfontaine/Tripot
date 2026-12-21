import { z } from "zod";

export const JourDePaieMoveSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("roll") }),
  z.strictObject({ k: z.literal("end") }),
  z.strictObject({ k: z.literal("choose"), option: z.string().min(1).max(40) }),
  z.strictObject({ k: z.literal("vote"), for: z.string().min(1).max(32) }),
  z.strictObject({ k: z.literal("rps"), pick: z.enum(["pierre", "feuille", "ciseaux"]) }),
  /** Se servir d'une affaire possédée (vélo, trottinette, meuble) : index dans sa liste d'affaires. */
  z.strictObject({ k: z.literal("use"), deal: z.number().int().min(0).max(99) }),
  z.strictObject({ k: z.literal("borrow"), amount: z.number().int().min(100).max(10_000).multipleOf(100) }),
  z.strictObject({ k: z.literal("repay"), amount: z.number().int().min(1).max(1_000_000) }),
]);
export type JourDePaieMove = z.infer<typeof JourDePaieMoveSchema>;
