import type { ActionInput } from "@tripot/shared";
import type { ClientState } from "../net/client.js";

/** Un écran de la plateforme : construit une fois, mis à jour à chaque changement d'état. */
export interface Screen {
  el: HTMLElement;
  /** Boutons propres à cet écran, ajoutés à la barre du haut. */
  tools?: HTMLElement[];
  update?(s: ClientState): void;
  destroy?(): void;
}

/** Ce que la coquille offre aux écrans. */
export interface Shell {
  state(): ClientState | null;
  me(): { id: string; ready: boolean; host: boolean; guest: boolean } | null;
  act(a: ActionInput): void;
  toast(text: string): void;
  confirm(title: string, body: string, ok: string, run: () => void): void;
}
