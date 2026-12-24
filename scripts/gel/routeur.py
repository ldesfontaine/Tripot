#!/usr/bin/env python3
"""
Relie un serveur et un navigateur par un vrai réseau IP, chacun dans son espace réseau, sans droits particuliers :
    unshare -Urn python3 -I scripts/gel/routeur.py <aller-retour ms> <gels « début:durée », ms> <mode> <journal> -- <serveur…> -- <navigateur…>
Chaque paquet passe par ici, est retardé de la moitié de l'aller-retour, puis réémis. Pendant un gel :
    perdre  : les paquets disparaissent, et TCP doit s'en apercevoir et réessayer (wifi coupé) ;
    retenir : ils attendent la fin du gel (borne saturée).
« @fichier » à la place des gels : une ligne « heure:durée:mode[:n] » par gel (ms depuis 1970), lue en cours de route.
Le serveur répond aussi en 10.9.0.11 à 10.9.0.13 : « n » ne gèle que les paquets de cette adresse, donc d'un seul joueur.
Les deux côtés utilisent le vrai TCP du noyau. S'arrête quand le navigateur se termine.
"""
import fcntl, heapq, os, select, struct, subprocess, sys, time

TUNSETIFF, IFF_TUN, IFF_NO_PI = 0x400454CA, 0x0001, 0x1000


def side(me: str, other: str, cmd: list[str], out) -> tuple[int, subprocess.Popen]:
    """Un espace réseau neuf, son interface, et le programme qui y vit."""
    os.unshare(os.CLONE_NEWNET)
    fd = os.open("/dev/net/tun", os.O_RDWR | os.O_NONBLOCK)
    fcntl.ioctl(fd, TUNSETIFF, struct.pack("16sH22x", b"tun0", IFF_TUN | IFF_NO_PI))
    more = [["addr", "add", f"10.9.0.{n}/32", "dev", "tun0"] for n in (11, 12, 13)] if me == "10.9.0.1" else []
    route = [] if me == "10.9.0.1" else [["route", "add", "10.9.0.0/24", "dev", "tun0"]]
    for args in (["link", "set", "lo", "up"], ["addr", "add", me, "peer", other, "dev", "tun0"], ["link", "set", "tun0", "up"], *more, *route):
        subprocess.run(["ip", *args], check=True)
    return fd, subprocess.Popen(cmd, stdout=out, stderr=subprocess.STDOUT, pass_fds=())


def main() -> int:
    cut = sys.argv.index("--")
    rtt, freezes, mode, log = sys.argv[1:cut]
    rest = sys.argv[cut + 1 :]
    k = rest.index("--")
    half = float(rtt) / 2000
    live = freezes[1:] if freezes.startswith("@") else None
    plan = [] if live else [(*(float(v) / 1000 for v in f.split(":")), mode, None) for f in freezes.split(",") if f]
    with open(log, "w") as out:
        a, server = side("10.9.0.1", "10.9.0.2", rest[:k], out)
        time.sleep(1.5)
        b, browser = side("10.9.0.2", "10.9.0.1", rest[k + 1 :], None)
        start = None
        queue: list[tuple[float, int, int, bytes]] = []
        n = 0
        looked = 0.0
        while browser.poll() is None:
            now = time.monotonic()
            if live and start is not None and now - looked > 0.05:
                looked = now
                shift = time.time() - (now - start)
                if os.path.exists(live):
                    lines = [x.split(":") for x in open(live).read().split()]
                    plan = [(float(x[0]) / 1000 - shift, float(x[1]) / 1000, x[2], int(x[3]) if len(x) > 3 else None) for x in lines]
            wait = min(0.05, max(0.0, queue[0][0] - now)) if queue else 0.05
            for fd in select.select([a, b], [], [], wait)[0]:
                data = os.read(fd, 65536)
                now = time.monotonic()
                # Le premier paquet du navigateur donne l'heure zéro.
                if start is None and fd == b and data[0] >> 4 == 4:
                    start = now
                    print("zero", round(time.time() * 1000), flush=True)
                at = now + half
                who = data[19] if fd == b else data[15]
                hole = next((f for f in plan if start is not None and f[0] <= now - start < f[0] + f[1] and f[3] in (None, who)), None)
                if hole and hole[2] == "perdre":
                    continue
                if hole:
                    at = max(at, start + hole[0] + hole[1])
                n += 1
                heapq.heappush(queue, (at, n, b if fd == a else a, data))
            now = time.monotonic()
            while queue and queue[0][0] <= now:
                _, _, to, data = heapq.heappop(queue)
                os.write(to, data)
        server.terminate()
        return browser.returncode


sys.exit(main())
