/** Version du protocole réseau. Incrémentée à chaque changement incompatible. */
export const PROTOCOL_VERSION = 16;

/** Taille max d'un message WebSocket (octets). Au-delà, le serveur coupe. */
export const MAX_MESSAGE_BYTES = 4 * 1024;

/** Alphabet des codes de salon : sans caractères ambigus (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 5;

export const NAME_MIN = 2;
export const NAME_MAX = 16;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/**
 * Couleurs joueurs, dans l'ordre où elles sont données à qui n'en choisit pas : orange, bleu, paille, lilas, violet, corail, ciel, crème.
 * Les quatre premières sont les plus éloignées, aussi pour un daltonien. Aucun vert ni teal, rien de fluo, et lisibles en traits fins sur
 * les fonds de TheStick (contrôlé par player-colors.test.ts).
 */
export const PLAYER_COLORS = [0xef9614, 0x4e71d9, 0xf9e58c, 0xd4ade9, 0xa58cfb, 0xf8a49a, 0xb4e2fc, 0xfcf5e4] as const;

/** Les couleurs d'avant, gardées par les comptes et les sauvegardes, et celle qui remplace chacune. */
export const FORMER_COLORS: Readonly<Record<number, number>> = {
  0xd96542: 0xef9614, // orange
  0xb999c7: 0xd4ade9, // mauve → lilas
  0xe8b04a: 0xf9e58c, // ambre → paille
  0xe0607e: 0xf8a49a, // rose → corail
  0x8c9cff: 0x4e71d9, // bleu
  0xf2e6d8: 0xfcf5e4, // crème
  0xc2417a: 0xb4e2fc, // framboise → ciel
  0x9a6bff: 0xa58cfb, // violet
};
export const currentColor = (c: number): number => FORMER_COLORS[c] ?? c;

/** Intervalle du ping applicatif client (mesure RTT affichée dans l'UI). */
export const PING_INTERVAL_MS = 2000;

/** Durée pendant laquelle un joueur déconnecté garde sa place (reprise transparente). */
export const RECONNECT_GRACE_MS = 120_000;

/** Délai max pour s'authentifier après ouverture du socket. */
export const AUTH_TIMEOUT_MS = 5000;
