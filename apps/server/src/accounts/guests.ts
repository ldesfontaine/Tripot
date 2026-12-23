import { sanitizeName, type AccountBody, type TableInfo } from "@tripot/shared";
import { token } from "../ids.js";
import { hashToken } from "../invites.js";
import type { Journal } from "../journal.js";
import type { Lobby, Room } from "../lobby.js";
import { networkOf } from "../net.js";
import { KeyedBuckets } from "../rateLimit.js";
import { Refusal, type Call } from "./call.js";
import { setCookie } from "./cookies.js";
import type { LoginThrottle } from "./throttle.js";

/*
 * Entrer avec le seul lien d'une salle. Le lien ouvre la salle, le cookie dit qui l'on est dedans : un jeton de
 * 256 bits, haché côté serveur, qui ne vaut que pour la salle et meurt avec elle. Une place ne change de
 * navigateur qu'avec l'accord de l'hôte (Lobby.admit).
 *
 * Les limites comptent large : six amis derrière la même box entrent d'un coup.
 */

/** Le serveur oublie l'invité avec sa salle ; ceci n'est que la durée du cookie dans le navigateur. */
const COOKIE_LIFE = 30 * 24 * 3600_000;

export interface GuestDeps {
  lobby(): Lobby;
  throttle: LoginThrottle;
  journal: Journal;
  /** Invités présents venus d'une même adresse, toutes salles confondues. */
  maxPerAddress: number;
}

export function createGuests(d: GuestDeps, clock?: () => number) {
  /** Regarder derrière un lien : la page le redemande toutes les deux ou trois secondes pendant qu'elle attend. */
  const looks = new KeyedBuckets(60, 6, clock);
  /** Pseudos essayés : on ne doit pas pouvoir dresser la liste des comptes. */
  const names = new KeyedBuckets(20, 1 / 5, clock);
  /** Nouveaux invités. */
  const entries = new KeyedBuckets(15, 1 / 10, clock);
  /** Les deux à la fois, toutes salles confondues. */
  const wide = new KeyedBuckets(80, 1, clock);
  /** Demandes de reprise : chacune s'affiche chez l'hôte. */
  const claims = new KeyedBuckets(6, 1 / 20, clock);

  const take = (from: KeyedBuckets, key: string): void => {
    const b = from.of(key);
    const wait = b.wait();
    if (wait) throw new Refusal("slow_down", wait);
    b.take();
  };

  const hashOf = (c: Call): string | null => (c.jar.guest ? hashToken(c.jar.guest) : null);

  /** La salle de ce lien. Inconnu, remplacé ou fermé : même réponse, et l'essai compte pour l'adresse. */
  function roomOf(c: Call, salon: string): Room {
    const room = d.lobby().roomBySalon(salon);
    if (room) {
      // Un navigateur déjà connu a son propre compte : un voisin de box ne l'empêche pas de revenir.
      const mine = hashOf(c);
      take(looks, `${room.code}\n${mine && d.lobby().knowsGuest(mine) ? mine : networkOf(c.ip)}`);
      const account = c.login?.account;
      if (account && room.banned.has(account)) throw new Refusal("kicked");
      return room;
    }
    const { wait } = d.throttle.link(c.ip, null);
    throw wait ? new Refusal("slow_down", wait) : new Refusal("room_closed");
  }

  /** Jeton de ce navigateur : le sien s'il sert déjà, sinon un neuf. Un jeton inconnu n'est jamais adopté. */
  function identify(c: Call): string {
    const mine = hashOf(c);
    const t = mine && d.lobby().knowsGuest(mine) ? c.jar.guest! : token(32);
    c.cookies.push(setCookie("guest", t, c.host, c.secure, COOKIE_LIFE));
    return hashToken(t);
  }

  function look(room: Room, hash: string | null): TableInfo {
    const t = d.lobby().table(room, hash);
    if (t === "kicked") throw new Refusal("kicked");
    return t;
  }

  return {
    async table(c: Call, b: AccountBody<"table">): Promise<TableInfo> {
      return look(roomOf(c, b.token), hashOf(c));
    },

    async guest(c: Call, b: AccountBody<"guest">): Promise<TableInfo> {
      const lobby = d.lobby();
      const room = roomOf(c, b.token);
      const net = networkOf(c.ip);
      const before = look(room, hashOf(c));
      // Il a déjà sa place : un double clic, ou une réponse perdue en route.
      if (before.seat !== null) return before;
      if (room.closed) throw new Refusal("door_closed");
      const name = sanitizeName(b.name);
      if (!name) throw new Refusal("name_invalid");
      take(wide, net);
      take(names, `${room.code}\n${net}`);
      if (!lobby.nameFree(room, name)) throw new Refusal("name_taken", 0, lobby.freeName(room, name));
      if (before.full) throw new Refusal("room_full");
      if (lobby.guestsFrom(net) >= d.maxPerAddress) throw new Refusal("crowd");
      take(entries, `${room.code}\n${net}`);
      const hash = identify(c);
      lobby.welcome(room, hash, name, net);
      d.journal.noisy(net, `invité ${name} dans la salle ${room.code}, depuis ${c.ip}`);
      return look(room, hash);
    },

    async claim(c: Call, b: AccountBody<"claim">): Promise<TableInfo> {
      const lobby = d.lobby();
      const room = roomOf(c, b.token);
      const net = networkOf(c.ip);
      const mine = hashOf(c);
      look(room, mine);
      if (b.seat === null) {
        if (mine) lobby.dropClaim(room, mine);
        return look(room, mine);
      }
      take(claims, `${room.code}\n${net}`);
      const hash = identify(c);
      const no = lobby.claimSeat(room, hash, b.seat, net);
      if (no) throw new Refusal(no, no === "slow_down" ? 20_000 : 0);
      d.journal.noisy(net, `demande de reprise d'une place dans la salle ${room.code}, depuis ${c.ip}`);
      return look(room, hash);
    },

    /** Place d'invité de ce navigateur, sans lien sous la main (page rouverte). */
    known(c: Call): { name: string } | null {
      const found = d.lobby().guestOf(hashOf(c));
      return found && !found.guest.banned ? { name: found.guest.name } : null;
    },

    sweep(): void {
      for (const b of [looks, names, entries, wide, claims]) b.sweep();
    },
  };
}
