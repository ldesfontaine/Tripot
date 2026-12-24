# Ajouter un jeu à Tripot

Tripot est la plateforme hôte : comptes, salons, paramètres, réseau fiable, reconnexion,
persistance, pause. Un jeu est un **module isolé** qui se branche dessus par une interface
commune. Le cœur (`apps/server/src/lobby.ts`, `server.ts`, `protocol.ts`) ne connaît aucun jeu :
**rien à y modifier**.

## 1. Côté règles : `packages/shared/src/games/<id>/`

Créer le dossier avec au minimum `definition.ts` :

```ts
import { z } from "zod";
import { defineGame, type GameEngine } from "../types.js";

const settings = z.strictObject({
  maxPlayers: z.number().int().min(2).max(6).default(4), // obligatoire (le salon s'en sert)
  // … paramètres de partie, tous avec une valeur par défaut
});

const engine: GameEngine<MonEtat, MonCoup, MonEvenement> = {
  moveSchema,                 // zod strict de la forme des coups
  create(players, settings, ctx) { … },          // état initial
  apply(state, playerId, move, ctx) { … },       // { ok, state, events } | { ok: false, error }
  view(state, playerId) { … },                   // ce que CE joueur a le droit de voir
  tick(state, ctx) { … },                        // optionnel : échéances (chronos, enchères)
  forfeit(state, playerId, ctx) { … },           // optionnel : un joueur quitte la partie
  shiftTime(state, ms) { … },                    // optionnel : décaler les échéances après une pause
  waitingFor(state) { … },                       // optionnel : joueurs dont on attend une décision
  autoPlay(state, playerId, ctx) { … },          // optionnel : coup prudent pour un absent
  isOver(state) { … },
};

export const monJeu = defineGame({
  meta: { id: "mon-jeu", name: GAME_TITLES["mon-jeu"], // nom affiché, dans titles.ts
          tagline: "…", minPlayers: 2, kind: "board" },
  settings,
  fields: [ /* descripteurs d'UI des paramètres : int / bool / enum, libellés en français */ ],
  engine,
});
```

Puis l'ajouter au registre, `packages/shared/src/games/registry.ts` :

```ts
export const GAME_DEFS = [monoflopGame, jourDePaieGame, theStickGame, monJeu] as const;
```

Si les paramètres contiennent un entier `afkSec` (secondes, 0 = jamais) et que le moteur
fournit `waitingFor` + `autoPlay`, la plateforme joue automatiquement pour un joueur attendu
et déconnecté depuis ce délai. Même chose avec `idleSec` pour un joueur connecté mais inactif,
averti trente secondes avant.

C'est tout côté serveur : le jeu apparaît dans le catalogue, ses paramètres dans le salon
(validés par son schéma), ses coups passent par `game.move` (validés par `moveSchema` puis
`apply`), ses états sont sauvegardés sur disque et restaurés après redémarrage, la pause et
l'abandon fonctionnent.

### Règles du moteur (non négociables)

- **Pur** : pas d'E/S, pas d'horloge (utiliser `ctx.now`), pas de `Math.random` (utiliser
  `ctx.rng`, branché sur `crypto.randomInt` côté serveur).
- **Immuable** : ne jamais modifier l'état reçu ; cloner (`structuredClone`) puis retourner le nouveau.
- **Autoritaire** : `apply` vérifie tout (tour, phase, argent, propriété…) et renvoie une erreur
  lisible en français sinon. Le client n'est jamais cru.
- **Sérialisable** : l'état doit passer par `JSON.stringify` (persistance disque).
- **Secret** : `view(state, playerId)` retire ce que ce joueur ne doit pas voir (main, pioche…).
- **Événements** : décrire ce qui s'est passé (`dés`, `déplacement`, `paiement`…) pour que le
  client l'anime. Ils doivent eux aussi ne rien révéler de secret.

### Tests attendus

À côté du moteur (`engine.test.ts`) : un test par règle, et une boucle de parties aléatoires
complètes (graine fixe) qui vérifie les invariants du jeu à chaque coup. Voir
`games/monoflop/engine.test.ts`.

## 2. Côté écran : `apps/client/src/games/<id>/`

Une classe qui implémente `GameScreen` (`apps/client/src/games/registry.ts`) :

```ts
export class MonJeuScreen implements GameScreen {
  readonly el: HTMLElement;
  constructor(deps: GameScreenDeps) {
    // deps.client.onGame((view, events) => …) : nouvel état + événements à animer
    // deps.client.act({ t: "game.move", move: { … } }) : jouer un coup (fiable, idempotent)
    // deps.client.state.playerId / room : qui je suis, qui est là
  }
  rules(): Node[] { … }                  // la page « Règles » du menu Échap
  leaving(): string { … }                // « Quitter » : ce qu'on perd en partant maintenant
  tools = [{ label: "Journal", run }];   // facultatif : des entrées de plus dans le menu
  menuOpened(): void { … }               // facultatif, avec menuClosed : rendre la souris et les touches, puis les reprendre
  escape(): boolean { … }                // facultatif : vrai si Échap vient de servir au jeu ; sinon le menu s'ouvre
  update(state: ClientState): void { … } // appelé à chaque changement (ping, présence, actions en attente)
  destroy(): void { … }
}
```

Puis l'enregistrer :

```ts
export const GAME_SCREENS = { monoflop: …, "mon-jeu": (deps) => new MonJeuScreen(deps) };
```

Fournis gratuitement par la plateforme : lobby, paramètres, lien d'invitation, pause (bouton
hôte + voile), ping, reconnexion, toasts d'erreur (`ack.msg` du moteur), son, menu Échap et réglages. Un réglage propre au jeu
s'ajoute dans `ui/settings.ts`, avec `only(["mon-jeu"], …)`.

En partie il n'y a pas de barre : l'écran fait `calc(100vh - var(--bar))` de haut, donc toute la fenêtre, et laisse au logo un carré de
`var(--corner)` en haut à gauche.

### Jeu de plateau : partir du socle

`games/common/board-screen.ts` fournit l'écran complet : scène plein cadre, tour, joueurs avec
portrait du pion et dossier au survol, file d'animation, journal à la demande et dernier événement en
sous-titre, carte tirée, règles, réglages d'affichage, classement. Le jeu écrit les méthodes abstraites
(`animate`, `renderActions`, `seat`, `notable`, `rules`…).

- En permanence, seulement ce qui sert à jouer maintenant. Un détail va dans le dossier (`seat().body`),
  une alerte rare sur le joueur (`seat().tags`).
- Une décision à prendre : `this.roomy = true` dans `renderActions` ouvre une vraie fiche, et la caméra
  recadre le plateau à côté. Un simple bouton reste posé sur le décor.
- `notable(ev)` choisit les événements qui méritent le sous-titre ; `corners` du plateau est son contour
  réel, celui que la caméra fait tenir dans la place libre.

`games/common/three/stage3d.ts` fournit la scène (lumière, caméra, qualité, souris, libération) ;
le plateau crée ses objets dans son constructeur et implémente `pick`, `highlight`, `tick`.
Exemples : `monoflop/` et `jour-de-paie/`.

- **Ne rien allouer en jeu** : créer à l'ouverture, puis montrer, cacher, déplacer. Un objet hors de
  la scène se libère dans `destroy()`. `pnpm soak` le vérifie : y ajouter le jeu.
- Rejouer les événements, puis se caler sur l'état ; animer l'action locale tout de suite.
- Aucun `innerHTML`, couleurs dynamiques par CSSOM (`dot()`), tailles et espacements de `base.css`.
- Lieu, objets, textes et sons inventés pour Tripot ; ajouter leur origine à `CREDITS.md`.
- Une affiche 3:4 dans `apps/client/public/art/<id>.webp` (scène dans `src/art/`, `pnpm art`).

## 3. Temps réel

Pour un jeu temps réel (`kind: "realtime"`), fournir `realtime` à la place de `engine` dans la
définition (interface `RealtimeEngine` de `games/types.ts`) : `create`, `input(état, joueur,
octets)`, `step(état)` (un tick ; l'état est mutable pour tenir 60 Hz), `snapshotFor(état,
joueur)` (paquet binaire ou null), `view` (JSON : joueurs, fin), `forfeit`, `isOver`. La
plateforme fait tourner la boucle, achemine les trames binaires et limite leur débit.
`canStart(paramètres, nbJoueurs)` permet de refuser un lancement (ex. 1 contre 1 à 3 joueurs).
Exemple complet : `games/thestick/` (simulation, codec delta, `BrHost`, `BrClient`).

## 4. Version

Nouveau jeu = version **MINOR** (0.x.0). Correctif = PATCH. Pas de saut de version.
