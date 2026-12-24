import type { ActionInput } from "@tripot/shared";
import type { ClientState } from "../net/client.js";

/** Un écran de la plateforme : construit une fois, mis à jour à chaque changement d'état. */
export interface Screen {
  el: HTMLElement;
  /** Échap : vrai si le jeu vient de s'en servir ; sinon, le menu s'ouvre. */
  escape?(): boolean;
  update?(s: ClientState): void;
  destroy?(): void;
}

/** Ce que la coquille offre aux écrans. */
export interface Shell {
  state(): ClientState | null;
  me(): { id: string; ready: boolean; host: boolean; guest: boolean } | null;
  act(a: ActionInput): void;
  toast(text: string, ms?: number): void;
  confirm(title: string, body: string, ok: string, run: () => void): void;
  /** Où l'hôte de la salle choisit qui héberge la partie. Un seul élément, déplacé là où sont ses outils. */
  readonly carrierSlot: HTMLElement;
}
