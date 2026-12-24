#!/usr/bin/env python3
"""
Un petit Internet sans droits particuliers : chaque site a son espace réseau, et tout paquet IP passe par ici.
    unshare -Urn python3 -I scripts/ami/routeur.py <plan.json>
Plan : {"sites": [{"ip": "10.9.0.1", "box": "aucune"|"cone"|"symetrique"}…], "aller": [[ms…]…], "pertes": 0.01, "coupures": "fichier"}
  - une box traduit les adresses comme chez soi : « cone » garde le même port public vers tout le monde, « symetrique » en change
    à chaque destinataire ; dans les deux cas, seul un paquet attendu entre ;
  - « coupures » : une ligne « site:début:fin » par câble débranché (ms depuis 1970), relue en cours de route.
Écrit d'abord un numéro de processus par site (pour nsenter), puis, à l'arrêt, les paquets partis vers une adresse inconnue.
"""
import fcntl, heapq, json, os, random, select, signal, struct, subprocess, sys, time

TUNSETIFF, IFF_TUN, IFF_NO_PI = 0x400454CA, 0x0001, 0x1000
HOME = "192.168.50.2"


def ip4(s: str) -> bytes:
    return bytes(int(x) for x in s.split("."))


def side(site: dict) -> tuple[int, subprocess.Popen]:
    os.unshare(os.CLONE_NEWNET)
    fd = os.open("/dev/net/tun", os.O_RDWR | os.O_NONBLOCK)
    fcntl.ioctl(fd, TUNSETIFF, struct.pack("16sH22x", b"tun0", IFF_TUN | IFF_NO_PI))
    me = site["ip"] if site["box"] == "aucune" else HOME
    for args in (["link", "set", "lo", "up"], ["addr", "add", f"{me}/32", "dev", "tun0"], ["link", "set", "tun0", "up", "mtu", "1400"], ["route", "add", "default", "dev", "tun0"]):
        subprocess.run(["ip", *args], check=True)
    return fd, subprocess.Popen(["sleep", "infinity"])


def patch(p: bytearray, at: int, new: bytes, sums: list[int]) -> None:
    """Remplace des octets et corrige les sommes de contrôle qui les couvrent."""
    old = bytes(p[at : at + len(new)])
    p[at : at + len(new)] = new
    for s in sums:
        total = (~struct.unpack_from("!H", p, s)[0]) & 0xFFFF
        for k in range(0, len(new), 2):
            total += (~struct.unpack_from("!H", old, k)[0] & 0xFFFF) + struct.unpack_from("!H", new, k)[0]
        while total >> 16:
            total = (total & 0xFFFF) + (total >> 16)
        struct.pack_into("!H", p, s, (~total & 0xFFFF) or 0xFFFF)


class Box:
    """La traduction d'adresses d'une box, et ce qu'elle laisse entrer."""

    def __init__(self, ip: str, kind: str):
        self.ip, self.kind = ip4(ip), kind
        self.out: dict[tuple, int] = {}
        self.back: dict[tuple, int] = {}
        self.seen: set[tuple] = set()
        self.port = 20000

    def leave(self, p: bytearray) -> bool:
        ihl, proto = (p[0] & 15) * 4, p[9]
        if self.kind == "aucune":
            return True
        if proto not in (6, 17):
            return False
        src, dst = struct.unpack_from("!HH", p, ihl)
        far = (proto, bytes(p[16:20]), dst)
        key = (proto, src) if self.kind == "cone" else (proto, src, *far)
        if key not in self.out:
            self.port += random.randint(1, 9)
            self.out[key] = self.port
            self.back[(proto, self.port)] = src
        port = self.out[key]
        self.seen.add((*far, port))
        inner = ihl + (16 if proto == 6 else 6)
        patch(p, 12, self.ip, [10, inner])
        patch(p, ihl, struct.pack("!H", port), [inner])
        return True

    def enter(self, p: bytearray) -> bool:
        if self.kind == "aucune":
            return True
        ihl, proto = (p[0] & 15) * 4, p[9]
        if proto not in (6, 17):
            return False
        src, dst = struct.unpack_from("!HH", p, ihl)
        if (proto, bytes(p[12:16]), src, dst) not in self.seen:
            return False
        inner = ihl + (16 if proto == 6 else 6)
        patch(p, 16, ip4(HOME), [10, inner])
        patch(p, ihl + 2, struct.pack("!H", self.back[(proto, dst)]), [inner])
        return True


def main() -> None:
    plan = json.load(open(sys.argv[1]))
    sites = plan["sites"]
    fds, keep = [], []
    for s in sites:
        fd, holder = side(s)
        fds.append(fd)
        keep.append(holder)
    boxes = [Box(s["ip"], s["box"]) for s in sites]
    where = {ip4(s["ip"]): k for k, s in enumerate(sites)}
    print(" ".join(str(h.pid) for h in keep), flush=True)
    lost, cuts, looked = 0, [], 0.0
    strange: dict[str, int] = {}
    running = [True]
    signal.signal(signal.SIGTERM, lambda *_: running.clear())
    queue: list[tuple[float, int, int, bytes]] = []
    n = 0
    # Une perte ne reclasse rien : l'ordre des paquets d'une paire est gardé.
    while running:
        now = time.monotonic()
        if now - looked > 0.02:
            looked = now
            try:
                cuts = [(int(a), float(b), float(c)) for a, b, c in (x.split(":") for x in open(plan["coupures"]).read().split())]
            except (OSError, ValueError):
                pass
        clock = time.time() * 1000
        dead = {k for k, a, b in cuts if a <= clock < b}
        wait = min(0.02, max(0.0, queue[0][0] - now)) if queue else 0.02
        for fd in select.select(fds, [], [], wait)[0]:
            for _ in range(64):
                try:
                    p = bytearray(os.read(fd, 65536))
                except BlockingIOError:
                    break
                k = fds.index(fd)
                if p[0] >> 4 != 4:
                    continue
                to = where.get(bytes(p[16:20]))
                if to is None:
                    if p[16] < 224:
                        name = ".".join(str(x) for x in p[16:20])
                        strange[name] = strange.get(name, 0) + 1
                    continue
                if k in dead or to in dead or not boxes[k].leave(p):
                    continue
                if random.random() < plan["pertes"]:
                    lost += 1
                    continue
                n += 1
                heapq.heappush(queue, (time.monotonic() + plan["aller"][k][to] / 1000, n, to, bytes(p)))
        now = time.monotonic()
        while queue and queue[0][0] <= now:
            _, _, to, data = heapq.heappop(queue)
            p = bytearray(data)
            if to in dead or not boxes[to].enter(p):
                continue
            try:
                os.write(fds[to], bytes(p))
            except OSError:
                pass
    print(json.dumps({"ailleurs": strange, "perdus": lost, "passes": n}), flush=True)
    for h in keep:
        h.kill()


main()
