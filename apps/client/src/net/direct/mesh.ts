import type { IceServer, Signal } from "@tripot/shared";

/*
 * Les liens directs entre joueurs d'une salle : une liaison WebRTC par paire, ouverte d'avance. Le serveur ne sert qu'à se présenter. Entre deux
 * joueurs, c'est toujours le même qui appelle (le plus petit numéro) ; l'autre dit seulement qu'il est là. Ce qui arrive d'un joueur est
 * hostile : textes bornés, rien que des données, ni son ni image.
 */

type Heard = Omit<Signal, "to"> & { from: string };

/** Canal des mesures, à un numéro convenu d'avance. */
const PULSE_ID = 100;
/** Une mesure par seconde ; sans réponse pendant ça, le lien est mort (ms). */
const PULSE_MS = 1000;
const DEAD_MS = 6000;
/** Temps laissé à un essai, et attente avant le suivant, de plus en plus longue (ms). */
const TRY_MS = 10_000;
const AGAIN_MS = [500, 1000, 2000, 4000, 8000];
const MAX_ICE = 24;
/** Un pair qui insiste n'obtient pas plus d'un essai toutes les deux secondes : ni liaisons à la chaîne, ni réponses en rafale. */
const CALM_MS = 2000;

/** Une adresse qu'un autre joueur propose : en UDP, sur un port ordinaire. */
const CANDIDATE = /^candidate:\S{1,64} [12] udp \d{1,10} \S{1,80} (\d{1,5}) typ (host|srflx|prflx|relay)( |$)/i;
const fair = (c: string): boolean => Number(CANDIDATE.exec(c)?.[1] ?? 0) >= 1024;
/** Sa description, sans les adresses qu'elle contiendrait, et seulement si elle ne parle que de données. */
const plain = (sdp: string): string | null => (/^m=(?!application )/m.test(sdp) ? null : sdp.replace(/^a=candidate:.*(\r?\n|$)/gm, ""));

interface Peer {
  id: string;
  gen: number;
  pc: RTCPeerConnection | null;
  pulse: RTCDataChannel | null;
  up: boolean;
  born: number;
  heard: number;
  trips: number[];
  tries: number;
  /** Prochain essai prévu ; 0 : aucun. */
  nextAt: number;
  /** Adresses à envoyer, et adresses reçues trop tôt. */
  out: string[];
  early: string[];
  got: number;
  timer: number;
  /** Dernier appel suivi, dernière réponse à « je suis là », dernière offre acceptée. */
  called: number;
  replied: number;
  offered: number;
}

export interface MeshOut {
  signal(s: Omit<Signal, "t">): void;
  /** Un lien s'est ouvert, ou fermé. */
  up(id: string): void;
  down(id: string): void;
  /** Le porteur a ouvert un canal de jeu, marqué du numéro de son passage. */
  channel(from: string, term: number, c: RTCDataChannel): void;
}

export class Mesh {
  private readonly peers = new Map<string, Peer>();
  private readonly timer: number;

  constructor(
    private readonly me: string,
    private readonly servers: IceServer[],
    private readonly out: MeshOut,
  ) {
    this.timer = window.setInterval(() => this.beat(), PULSE_MS / 2);
  }

  /** Avec qui se relier. */
  set(ids: readonly string[]): void {
    for (const [id, p] of this.peers) if (!ids.includes(id)) this.drop(p), this.peers.delete(id);
    for (const id of ids) {
      if (id === this.me || this.peers.has(id)) continue;
      this.peers.set(id, { id, gen: 0, pc: null, pulse: null, up: false, born: 0, heard: 0, trips: [], tries: 0, nextAt: 0, out: [], early: [], got: 0, timer: 0, called: -Infinity, replied: -Infinity, offered: -Infinity });
      this.out.signal({ to: id, gen: 0 });
    }
  }

  /** Aller-retour vers chacun des joueurs reliés (ms) : le plus court des derniers, sans les à-coups de sa page. */
  get trips(): [string, number][] {
    return [...this.peers.values()].filter((p) => p.up && p.trips.length).map((p) => [p.id, Math.min(60_000, Math.round(Math.min(...p.trips)))]);
  }
  isUp(id: string): boolean {
    return this.peers.get(id)?.up ?? false;
  }

  /** Un canal de jeu neuf vers ce joueur. À confier à l'ouvrier tout de suite : après, le navigateur refuse. */
  open(id: string, term: number): RTCDataChannel | null {
    const p = this.peers.get(id);
    return p?.up && p.pc ? p.pc.createDataChannel("partie", { protocol: String(term) }) : null;
  }

  close(): void {
    clearInterval(this.timer);
    for (const p of this.peers.values()) this.drop(p);
    this.peers.clear();
  }

  // --- Se relier ----------------------------------------------------------------------------------------

  private get now(): number {
    return performance.now();
  }
  private calls(p: Peer): boolean {
    return this.me < p.id;
  }

  hear(m: Heard): void {
    const p = this.peers.get(m.from);
    if (!p) return;
    if (m.offer !== undefined) return void this.answer(p, m.gen, m.offer);
    if (m.answer !== undefined && m.gen === p.gen && p.pc?.signalingState === "have-local-offer") {
      const sdp = plain(m.answer);
      if (sdp) p.pc.setRemoteDescription({ type: "answer", sdp }).then(() => this.flushEarly(p), () => this.again(p));
    }
    if (m.ice) return m.gen === p.gen ? this.reach(p, m.ice) : undefined;
    if (m.answer !== undefined) return;
    // « Je suis là. » Celui qui appelle appelle ; l'autre répond qu'il est là aussi.
    const { now } = this;
    if (this.calls(p)) {
      if (m.again && p.pc) return;
      if (now - p.called >= CALM_MS) this.call(p);
      // Trop tôt : on le rappellera, une fois. Sa page est neuve, le lien monté ne mène plus nulle part.
      else p.nextAt ||= p.called + CALM_MS;
    } else if (!m.again) {
      // Sa page est peut-être neuve, sur une machine à l'heure différente : ses numéros repartent.
      if (!p.up) p.gen = 0;
      if (now - p.replied < CALM_MS) return;
      p.replied = now;
      this.out.signal({ to: p.id, gen: 0, again: true });
    }
  }

  private begin(p: Peer, gen: number): RTCPeerConnection {
    this.drop(p);
    const pc = new RTCPeerConnection({ iceServers: this.servers });
    Object.assign(p, { gen, pc, born: this.now, nextAt: 0, out: [], early: [], got: 0, trips: [] });
    pc.onicecandidate = (e) => {
      if (p.pc !== pc || !e.candidate?.candidate || !fair(e.candidate.candidate)) return;
      p.out.push(e.candidate.candidate);
      // Groupées : le serveur compte nos messages.
      p.timer ||= window.setTimeout(() => this.flushOut(p), 60);
    };
    pc.onconnectionstatechange = () => p.pc === pc && (pc.connectionState === "failed" || pc.connectionState === "closed") && this.again(p);
    pc.ondatachannel = ({ channel }) => {
      const term = Number(channel.protocol);
      if (p.pc !== pc || channel.label !== "partie" || !/^\d{1,10}$/.test(channel.protocol)) return channel.close();
      this.out.channel(p.id, term, channel);
    };
    const pulse = (p.pulse = pc.createDataChannel("pouls", { negotiated: true, id: PULSE_ID }));
    pulse.onopen = () => {
      if (p.pc !== pc) return;
      Object.assign(p, { up: true, heard: this.now, tries: 0 });
      this.ping(p);
      this.out.up(p.id);
    };
    pulse.onclose = () => p.pc === pc && this.again(p);
    pulse.onmessage = ({ data }) => {
      if (p.pc !== pc || typeof data !== "string" || !/^[pr]\d{1,12}$/.test(data)) return;
      p.heard = this.now;
      if (data[0] === "p") return void (pulse.readyState === "open" && pulse.send(`r${data.slice(1)}`));
      const trip = Math.floor(this.now) - Number(data.slice(1));
      if (trip < 0) return;
      p.trips.push(trip);
      if (p.trips.length > 5) p.trips.shift();
    };
    return pc;
  }

  private call(p: Peer): void {
    // L'heure, pour qu'une page rechargée reparte toujours d'un numéro plus grand.
    p.called = this.now;
    const gen = Math.max(Date.now(), p.gen + 1);
    const pc = this.begin(p, gen);
    pc.createOffer()
      .then((o) => pc.setLocalDescription(o))
      .then(() => p.pc === pc && this.out.signal({ to: p.id, gen, offer: pc.localDescription!.sdp }))
      .catch(() => p.pc === pc && this.again(p));
  }

  private async answer(p: Peer, gen: number, offer: string): Promise<void> {
    const sdp = plain(offer);
    if (this.calls(p) || gen <= p.gen || !sdp || this.now - p.offered < CALM_MS / 2) return;
    p.offered = this.now;
    const pc = this.begin(p, gen);
    try {
      await pc.setRemoteDescription({ type: "offer", sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      if (p.pc !== pc) return;
      this.out.signal({ to: p.id, gen, answer: pc.localDescription!.sdp });
      this.flushEarly(p);
    } catch {
      if (p.pc === pc) this.again(p);
    }
  }

  private flushOut(p: Peer): void {
    p.timer = 0;
    while (p.out.length) this.out.signal({ to: p.id, gen: p.gen, ice: p.out.splice(0, 8) });
  }

  private reach(p: Peer, list: string[]): void {
    for (const c of list) {
      if (!fair(c) || p.got++ >= MAX_ICE) continue;
      if (p.pc?.remoteDescription) p.pc.addIceCandidate({ candidate: c, sdpMid: "0", sdpMLineIndex: 0 }).catch(() => {});
      else p.early.push(c);
    }
  }
  private flushEarly(p: Peer): void {
    const list = p.early.splice(0);
    p.got -= list.length;
    this.reach(p, list);
  }

  private drop(p: Peer): void {
    const { pc, up } = p;
    clearTimeout(p.timer);
    Object.assign(p, { pc: null, pulse: null, up: false, timer: 0 });
    if (pc) {
      pc.onicecandidate = pc.onconnectionstatechange = pc.ondatachannel = null;
      pc.close();
    }
    if (up) this.out.down(p.id);
  }

  /** Ce lien-là est perdu : on en refait un, sans insister trop vite. */
  private again(p: Peer): void {
    this.drop(p);
    // Plus rien n'est en cours : la prochaine offre, d'où qu'elle vienne, est la bonne.
    if (!this.calls(p)) p.gen = 0;
    p.nextAt = this.now + AGAIN_MS[Math.min(p.tries++, AGAIN_MS.length - 1)]!;
  }

  private beat(): void {
    const { now } = this;
    for (const p of this.peers.values()) {
      if (p.nextAt && now >= p.nextAt) {
        p.nextAt = 0;
        if (this.calls(p)) this.call(p);
        else if (!p.up) this.out.signal({ to: p.id, gen: 0 }), (p.nextAt = now + TRY_MS);
      } else if (p.up) {
        if (now - p.heard > DEAD_MS) this.again(p);
        else this.ping(p);
      } else if (p.pc && now - p.born > TRY_MS) this.again(p);
    }
  }
  private asked = 0;
  private ping(p: Peer): void {
    this.asked++;
    if (p.pulse?.readyState === "open" && (p.trips.length === 0 || this.asked % 2 === 0)) p.pulse.send(`p${Math.floor(this.now)}`);
  }
}
