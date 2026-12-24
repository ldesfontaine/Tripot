/*
 * Tous les réglages du réseau temps réel, avec leur raison. Un jeu ne les change pas. Étude et mesures :
 * docs/etudes/anti-lag.md. Durées en ticks (60 par seconde) sauf indication.
 */
export const TICK_RATE = 60;
export const TICK_MS = 1000 / TICK_RATE;

/** La grâce : ce qu'on peut jouer sans réponse, en plus du trajet habituel. Un paquet perdu à 300 ms laisse ce trou. */
export const GRACE = 30;
/** Le serveur attend un peu plus : la grâce commence chez le joueur, un trajet plus tôt. Ensuite, il le fait se poser. */
export const HOLD = GRACE + 20;
/** Les autres, eux, ne le voient jamais filer à plus de tant de fois la course. */
export const RUSH = 2.6;
/** Retard qu'on a le droit de rattraper, quand le compte est plein. */
export const CREDIT = HOLD;
/**
 * Rattraper un retard. `steps` : pas joués par tick ; `refill` : ticks pour que le compte se remplisse ; `backlog` : au-delà, les
 * plus vieux gestes sont jetés, pour que le contrôle revienne en moins d'une demi-seconde.
 * À quatre pas, un voleur qui coupait juste avant de courir ne restait qu'un dixième de seconde à découvert : touché parfois
 * 0 fois sur 20, contre 20 sur 20 sans couper. Plus lent que deux pas et demi, c'est le joueur honnête qui attend trop. Et les
 * autres le voient courir pour de bon : leur écran suit jusqu'à RUSH.
 * `trim` : compte vide après un simple paquet perdu, le surplus s'écarte un geste tous les tant de ticks (0 : d'un coup). Le joueur ralentit
 * d'un quart pendant une seconde, au lieu d'être ramené d'un mètre. Il n'y gagne ni vitesse ni élan : seulement un trajet plus long.
 */
export const CAREFUL = { steps: 2.5, refill: 600, backlog: GRACE - 2, trim: 4 } as const;
/** Les mêmes, pour un jeu où l'on se bat à vue (`brawl`) : couper n'y rapporte rien, et une ligne qui perd sans cesse des paquets y perd moins de gestes. */
export const BRAWL = { steps: 4, refill: 200, backlog: CREDIT, trim: 0 } as const;
/** Trous ordinaires, dus à la gigue : les rattraper ne coûte rien. */
export const FREE = 6;
/** Commandes laissées en file : de quoi absorber la gigue, pas plus. Chacune retarde tous ses gestes d'un tick. */
export const SLACK = 2;
/** Un temps perdu depuis plus de trois à six secondes ne se rattrape plus. */
export const RECENT = 180;

/** Retour dans le temps pour juger un coup : le retard habituel de ce joueur, un peu de marge, et jamais plus de 0,67 s. À 400 ms
 * d'aller-retour, affichage et gigue comptés, il en faut 35 ; un jeu où l'on se cache refuse en plus un coup sur qui est à l'abri. */
export const REWIND_MARGIN = 6;
export const REWIND = 40;

/** Prolonger la course d'un autre sans nouvelles : 0,2 s franchement, puis arrêt à 0,4 s. */
export const GLIDE = 12;
/** Retard d'affichage ajouté pour la gigue, au plus (ms). Au-delà, c'est un pic : attendre n'y changerait rien. */
export const JITTER_MAX = 180;

/** Sans nouvelles depuis (ms) : l'effet de mes coups attend le serveur ; petit signe ; message. */
export const DOUBT_MS = 150;
export const SIGN_MS = 400;
export const LOST_MS = 1000;

/** Joueur qui ne confirme plus rien : un instantané ou un paquet de temps en temps suffit, et le retour n'est pas une avalanche. */
export const SLOW_EVERY = 15;
/** Arrêté faute de réponse, il redit ce qu'il voudrait faire, un tick sur tant. */
export const PROBE = 10;
/** Trop vieux pour être montré : un effet, puis un fait (touché, volé). */
export const STALE = 18;
export const OLD = 240;

/** Instantanés gardés comme bases des suivants, et commandes par paquet. */
export const HISTORY = 80;
export const MAX_INPUTS = 64;
