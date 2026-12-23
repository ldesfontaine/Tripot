/** Version du protocole réseau. Incrémentée à chaque changement incompatible. */
export const PROTOCOL_VERSION = 7;

/** Taille max d'un message WebSocket (octets). Au-delà, le serveur coupe. */
export const MAX_MESSAGE_BYTES = 4 * 1024;

/** Alphabet des codes de salon : sans caractères ambigus (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 5;

export const NAME_MIN = 2;
export const NAME_MAX = 16;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Couleurs joueurs : prune/orange/chauds + froids bleutés. Aucun vert ni teal. */
export const PLAYER_COLORS = [0xd96542, 0xb999c7, 0xe8b04a, 0xe0607e, 0x8c9cff, 0xf2e6d8, 0xc2417a, 0x9a6bff] as const;

/** Intervalle du ping applicatif client (mesure RTT affichée dans l'UI). */
export const PING_INTERVAL_MS = 2000;

/** Durée pendant laquelle un joueur déconnecté garde sa place (reprise transparente). */
export const RECONNECT_GRACE_MS = 120_000;

/** Délai max pour s'authentifier après ouverture du socket. */
export const AUTH_TIMEOUT_MS = 5000;
