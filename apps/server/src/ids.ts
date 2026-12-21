import { randomBytes, randomInt } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@tripot/shared";

/** Jeton opaque (base64url), `bytes` octets d'entropie CSPRNG. */
export function token(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function shortId(): string {
  return randomBytes(9).toString("base64url");
}

export function roomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}
