import type { GameId } from "@tripot/shared";
import type { ClientState, GameClient } from "../net/client.js";
import type { GameMenu, MenuGame } from "../ui/menu.js";
import { JourDePaieScreen } from "./jour-de-paie/screen.js";
import { MonoFlopScreen } from "./monoflop/screen.js";
import { TheHeistScreen } from "./theheist/screen.js";
import { practice as heistPractice } from "./theheist/practice.js";
import { knowsHow } from "./thestick/guide.js";
import { practice } from "./thestick/practice.js";
import { TheStickScreen } from "./thestick/screen.js";

/*
 * Registre des écrans de jeu côté client. Ajouter un jeu = créer games/<id>/ et l'ajouter ici.
 */

export interface GameScreenDeps {
  client: GameClient;
  isHost: () => boolean;
  toast: (text: string) => void;
  /** Le menu Échap de la page ; absent (entraînement) : le jeu a le sien. */
  menu?: GameMenu;
}

export interface GameScreen extends MenuGame {
  readonly el: HTMLElement;
  /** Échap : vrai si le jeu vient de s'en servir ; sinon, le menu s'ouvre. */
  escape?(): boolean;
  update(s: ClientState): void;
  destroy(): void;
}

export const GAME_SCREENS: Record<GameId, (deps: GameScreenDeps) => GameScreen> = {
  monoflop: (deps) => new MonoFlopScreen(deps),
  "jour-de-paie": (deps) => new JourDePaieScreen(deps),
  thestick: (deps) => new TheStickScreen(deps),
  theheist: (deps) => new TheHeistScreen(deps),
};

/** Entraînement jouable dans la salle d'attente ; `ready` : le joueur connaît déjà les commandes ; `map` : le lieu choisi dans la salle, s'il y en a un. */
export const PRACTICE: Partial<Record<GameId, { open: (me: { name: string; color: number }, o: { map: string; close: () => void }) => { el: HTMLElement; destroy: () => void }; ready: () => boolean }>> = {
  thestick: { open: practice, ready: knowsHow },
  theheist: { open: heistPractice, ready: () => true },
};
