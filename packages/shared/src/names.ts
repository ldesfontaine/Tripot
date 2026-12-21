import { NAME_MAX, NAME_MIN, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants.js";

const NAME_RE = /^[\p{L}\p{N} _\-'.]+$/u;

/** Normalise un pseudo (NFC, espaces fusionnés). Retourne null s'il est invalide. */
export function sanitizeName(raw: string): string | null {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  const len = [...name].length;
  if (len < NAME_MIN || len > NAME_MAX) return null;
  if (!NAME_RE.test(name)) return null;
  return name;
}

const CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** Normalise un code de salon saisi (majuscules, sans espaces). */
export function normalizeRoomCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  return CODE_RE.test(code) ? code : null;
}
