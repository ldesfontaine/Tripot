import type { IceServer } from "@tripot/shared";
import { z } from "zod";

/*
 * Ce qu'il faut à deux navigateurs pour se trouver. Un serveur STUN public dit à chacun son adresse. Le relais (TURN de Cloudflare) est prévu mais
 * éteint : sans clé, rien n'est appelé. Ces adresses ne partent qu'à un joueur qui a dit oui à la liaison directe.
 */

export interface IceConfig {
  stun: string[];
  relay: { keyId: string; token: string; url: string } | null;
}

const TURN_API = "https://rtc.live.cloudflare.com/v1/turn/keys";
/** Identifiants de courte durée : le temps d'une soirée. */
const TTL_S = 6 * 3600;
const WAIT_MS = 4000;

const Answer = z.object({ iceServers: z.array(z.object({ urls: z.union([z.string().max(300), z.array(z.string().max(300)).max(10)]), username: z.string().max(200).optional(), credential: z.string().max(200).optional() })).max(6) });

export function iceConfig(env: NodeJS.ProcessEnv): IceConfig {
  const stun = (env.TRIPOT_STUN ?? "stun:stun.cloudflare.com:3478").split(",").map((s) => s.trim()).filter(Boolean);
  for (const s of stun) if (!/^stuns?:[\w.:[\]-]+$/.test(s)) throw new Error(`TRIPOT_STUN : adresse illisible : ${s}`);
  const [keyId, token] = [env.TRIPOT_TURN_KEY_ID, env.TRIPOT_TURN_KEY_TOKEN];
  if (Boolean(keyId) !== Boolean(token)) throw new Error("TRIPOT_TURN_KEY_ID et TRIPOT_TURN_KEY_TOKEN vont ensemble.");
  if (keyId && !/^[\w-]{1,80}$/.test(keyId)) throw new Error("TRIPOT_TURN_KEY_ID : identifiant illisible.");
  return { stun, relay: keyId && token ? { keyId, token, url: env.TRIPOT_TURN_API ?? TURN_API } : null };
}

/** `trouble` : le relais n'a pas répondu ; on se passe de lui. */
export function createIce(config: IceConfig, trouble: (e: unknown) => void, now: () => number = Date.now): () => Promise<IceServer[]> {
  const base: IceServer[] = config.stun.length ? [{ urls: config.stun }] : [];
  let kept: { at: number; servers: Promise<IceServer[]> } | null = null;
  const ask = async ({ keyId, token, url }: NonNullable<IceConfig["relay"]>): Promise<IceServer[]> => {
    const res = await fetch(`${url}/${keyId}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TTL_S }),
      signal: AbortSignal.timeout(WAIT_MS),
      redirect: "error",
    });
    if (!res.ok) throw new Error(`relais : réponse ${res.status}`);
    return Answer.parse(await res.json()).iceServers.map((s) => ({ ...s, urls: [s.urls].flat() }));
  };
  return async () => {
    if (!config.relay) return base;
    // Les mêmes pour tous pendant une demi-heure : un joueur qui insiste ne fait pas appeler le relais en boucle.
    if (!kept || now() - kept.at > 1_800_000) kept = { at: now(), servers: ask(config.relay) };
    try {
      return [...base, ...(await kept.servers)];
    } catch (e) {
      kept = null;
      trouble(e);
      return base;
    }
  };
}
