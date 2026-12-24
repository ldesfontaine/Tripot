"""
L'entrée du casino (y de 0,6 à 7,85, plafond bas) : même fabrique, mêmes feuilles que la grande salle, rangée dans le même fichier.
Aucune lumière cuite ici : on y vit sous 3,4 m, seules les lampes des règles éclairent. Les volumes sont ceux de maps.ts.
"""
import math

import numpy as np

import kit as K
from outils import X, Y, Z

W0, W1, S0, N0, H0 = 0.6, 45.4, 0.6, 7.85, 3.4
#: Vides nus : une sortie y a son modèle, une gaine y cache le mur. Les passages, eux, viennent de maps.ts.
NUS = {"n": [(14.5, 18.9, 1.12), (35.1, 39.1, 1.12)], "s": [(35.35, 38.25, 2.75), (21.1, 24.9, 2.72), (7.95, 10.85, 2.75)]}
PARAVENTS = [(12.90, 4.6, 13.06, 7.85), (32.94, 4.6, 33.10, 7.85)]
BACS = [(18.8, 5.4, 20.6, 6.0), (25.4, 5.4, 27.2, 6.0)]
COMPTOIRS = [(14, 2.6, 18, 3.4), (28, 2.6, 32, 3.4)]
JARDINIERE = (22, 3.6, 24, 5.0)
#: Le dallage : ivoire au milieu, moquette dans les ailes.
MILIEU = (18.4, 27.6)


def pourtour(x0, y0, x1, y1, nus, fait):
    """
    Quatre murs vus de l'intérieur. Les passages se lisent dans maps.ts ; `nus` (s, n, o, e) : ce qui reste sans habit, (début, fin, hauteur), en x pour sud et
    nord, en y pour ouest et est.
    """
    for cote, rot, l, orig, u, mur_ in (("n", 0, x1 - x0, (x0, y1), lambda a, b: (a - x0, b - x0), ("x", y1 + 0.15, x0, x1)), ("s", 180, x1 - x0, (x1, y0), lambda a, b: (x1 - b, x1 - a), ("x", y0 - 0.15, x0, x1)),
                                        ("o", 90, y1 - y0, (x0, y0), lambda a, b: (a - y0, b - y0), ("y", x0 - 0.15, y0, y1)), ("e", -90, y1 - y0, (x1, y1), lambda a, b: (y1 - b, y1 - a), ("y", x1 + 0.15, y0, y1))):
        caches = list(nus.get(cote, ()))
        libres = [(a, b, h) for a, b, bas, h in K.PLAN.passages(*mur_, K.CLOISONS) if bas < 0.05 and not any(p - 0.02 < a and b < q + 0.02 for p, q, _ in caches)]
        portes, bouches = [t for t in libres if t[2] > 1.5], [t for t in libres if t[2] <= 1.5]
        fait(rot, l, orig, [(*u(a, b), min(h, H0)) for a, b, h in portes], [(*u(a, b), h) for a, b, h in bouches + caches])


def sol():
    k = K.k
    a, b = MILIEU
    h, t = 0.004, 0.22
    for x0, x1 in ((W0, a), (b, W1)):
        k.face((x0, S0, h), X, Y, x1 - x0, N0 - S0, "tapis", (x0, S0), pas=1.1)
    # Dalles d'un mètre et demi, serties d'un filet de laiton ; un cadre de portor.
    k.face((a + t, S0 + t, h), X, Y, b - a - 2 * t, N0 - S0 - 2 * t, "ivoire", (0.3, 0.2), pas=1.1, teinte=(0.80, 0.74, 0.66))
    for o, lx, ly in (((a, S0), b - a, t), ((a, N0 - t), b - a, t), ((a, S0 + t), t, N0 - S0 - 2 * t), ((b - t, S0 + t), t, N0 - S0 - 2 * t)):
        k.face((*o, h), X, Y, lx, ly, "portor", o, pas=1.1)
    f = 0.018
    n, m = 6, 5
    for i in range(n + 1):
        x = a + t + i * (b - a - 2 * t) / n
        k.face((x - f / 2, N0 - t, h + 0.002), -Y, X, N0 - S0 - 2 * t, f, "moulures", bande="poli")
    for j in range(m + 1):
        y = S0 + t + j * (N0 - S0 - 2 * t) / m
        k.face((a + t, y - f / 2, h + 0.002), X, Y, b - a - 2 * t, f, "moulures", bande="poli")
    # Un losange de portor à chaque croisement.
    for i in range(1, n):
        for j in range(1, m):
            x, y, r = a + t + i * (b - a - 2 * t) / n, S0 + t + j * (N0 - S0 - 2 * t) / m, 0.16
            k.mail([(x - r, y, h + 0.003), (x, y - r, h + 0.003), (x + r, y, h + 0.003), (x, y + r, h + 0.003)], np.broadcast_to((0, 0, 1), (4, 3)), [(x - r, y), (x, y - r), (x + r, y), (x, y + r)], "portor", [(0, 1, 2), (0, 2, 3)])
    # Bordure de la moquette, le long des murs des ailes.
    e, w = 0.10, 0.34
    for x0, x1 in ((W0, a), (b, W1)):
        for y in (S0 + e, N0 - e - w):
            k.face((x0, y, h + 0.003), X, Y, x1 - x0, w, "moulures", (x0, 0), bande="bordure", pas=2.4)


def mur(rot, l, orig, portes, nus):
    k = K.k
    with k.pose(*orig, 0, rot):
        marge = [(p - 0.16, q + 0.16) for p, q, _ in portes]
        haut = marge + [(p, q) for p, q, z in nus if z > 1.5]
        bas = [(p - 0.04, q + 0.04) for p, q, z in nus if z < 1.5]
        for x0, x1 in K.vides(0, l, haut + bas):
            k.baguette(x0, x1, 0, 0.13, 0.030, feuille="portor", dessus="portor", pas=2.0)
            K.soubassement(x0, x1)
        for x0, x1 in K.vides(0, l, haut + [(p, q) for p, q, z in nus if 1.05 < z < 1.5]):
            k.baguette(x0, x1, 1.02, 1.06, 0.040)
            k.baguette(x0, x1, 1.06, 1.10, 0.030, bande="perles")
        for x0, x1 in K.vides(0, l, haut):
            n, w = K.travees(x1 - x0, 2.5)
            for i in range(n):
                a, b = x0 + i * w + 0.12, x0 + (i + 1) * w - 0.12
                if b - a < 0.05:
                    continue
                k.face((a, -0.0125, 1.10), X, Z, b - a, 1.62, "damas", (a, 1.1), pas=0.8)
                if b - a > 0.6:
                    with k.avec(detail=True):
                        for z in (1.17, 2.62):
                            k.baguette(a + 0.05, b - 0.05, z, z + 0.035, 0.022, bande="poli")
                        for u in (a + 0.05, b - 0.085):
                            k.baguette(u, u + 0.035, 1.205, 2.62, 0.022, bande="poli", bouts=False)
            for i in range(n + 1):
                u = min(max(x0 + i * w, x0 + 0.12), x1 - 0.12)
                if x1 - x0 > 0.5:
                    # Au-dessus d'une bouche ou d'une gaine, il s'arrête à la cimaise.
                    K.pilastre(u, 1.13 if any(p - 0.12 < u < q + 0.12 for p, q in bas) else 0.13, 2.72)
        for p, q, z1 in portes:
            k.face((p + 0.006, 0.0, 0), Y, Z, 0.30, z1, "noyer", (0.1, 0), couche=True)
            k.face((q - 0.006, 0.30, 0), -Y, Z, 0.30, z1, "noyer", (0.5, 0), couche=True)
            k.face((p, 0.30, z1 - 0.006), X, -Y, q - p, 0.30, "noyer", (p, 0.2), pas=1.0)
            for u in (p - 0.16, q):
                k.baguette(u, u + 0.16, 0.0, z1, 0.055)
                k.baguette(u - 0.01, u + 0.17, 0.0, 0.22, 0.075, feuille="portor", dessus="portor")
                k.baguette(u + 0.055, u + 0.105, 0.26, z1 - 0.04, 0.064, bande="poli", bouts=False)
        # Corniche basse : chevrons, frise dorée, un nez de noyer sous le plafond.
        for x0, x1 in K.vides(0, l, marge):
            k.baguette(x0, x1, 2.72, 2.84, 0.05, bande="chevron", pas=2.0)
        k.baguette(0, l, 2.84, 3.00, 0.075, pas=2.0)
        k.baguette(0, l, 3.00, 3.22, 0.10, bande="frise", pas=2.0)
        k.baguette(0, l, 3.22, 3.30, 0.14, bande="oves", pas=2.0)
        k.baguette(0, l, 3.30, H0 - 0.012, 0.17, pas=2.0)


#: Les trous du plancher de la mezzanine, au-dessus des échelles.
TROUS = [(4.4, 4.4, 5.6, 5.6), (40.4, 4.4, 41.6, 5.6), (26.4, 37.8, 27.6, 39.0)]


def plafond(x0, y0, x1, y1, riche=True, teinte=None):
    """Des caissons, percés aux échelles ; une poutre toutes les trois travées, en travers de la pièce."""
    k = K.k
    z = H0 - 0.012
    nx, ny = max(1, round((x1 - x0) / 2.4)), max(1, round((y1 - y0) / 2.4))
    w, d = (x1 - x0) / nx, (y1 - y0) / ny
    trous = [t for t in TROUS if t[0] < x1 and t[2] > x0 and t[1] < y1 and t[3] > y0]
    coupe = lambda lo, n, e, i: sorted({round(lo + q * e, 4) for q in range(n + 1)} | {t[j] for t in trous for j in (i, i + 2) if lo < t[j] < lo + n * e})
    xs, ys = coupe(x0, nx, w, 0), coupe(y0, ny, d, 1)
    for a, b in zip(xs, xs[1:]):
        for c, e in zip(ys, ys[1:]):
            mx, my = (a + b) / 2, (c + e) / 2
            if any(t[0] < mx < t[2] and t[1] < my < t[3] for t in trous):
                continue
            i, j = int((mx - x0) / w), int((my - y0) / d)
            # Chaque caisson est entier dans sa travée : un morceau en prend sa part.
            u, v = (a - x0 - i * w) / w * 2.4, (y0 + (j + 1) * d - e) / d * 2.4
            p = np.array([(a, e, z), (b, e, z), (b, c, z), (a, c, z)])
            q = np.array([(u, v), (u + (b - a) / w * 2.4, v), (u + (b - a) / w * 2.4, v + (e - c) / d * 2.4), (u, v + (e - c) / d * 2.4)])
            k.mail(p, np.broadcast_to((0, 0, -1), p.shape), q, "caisson", [(0, 1, 2), (0, 2, 3)], teinte)
    if not riche:
        return
    long_, n, e = (True, nx, w) if x1 - x0 >= y1 - y0 else (False, ny, d)
    for i in range(3, n, 3):
        at = (x0 if long_ else y0) + i * e
        if any(t[0 if long_ else 1] - 0.2 < at < t[2 if long_ else 3] + 0.2 for t in trous):
            continue
        o, l, rot = ((at, y0), y1 - y0, 90) if long_ else ((x0, at), x1 - x0, 0)
        with k.pose(*o, z, rot):
            for s in (0, 180):
                with k.pose(l / 2, 0, 0, s):
                    k.face((-l / 2, -0.11, -0.11), X, Z, l, 0.11, "noyer", (0.1, 0.4), pas=2.4)
            k.face((0, 0.11, -0.11), X, -Y, l, 0.22, "noyer", (0.3, 0.2), pas=2.4)
            k.face((0, 0.045, -0.114), X, -Y, l, 0.09, "moulures", bande="chevron", pas=2.4)


def porte():
    """Les portes sur la rue, fermées pour la nuit : quatre vantaux de noyer, des vitraux éteints, un cartouche de laiton."""
    k = K.k
    with k.pose(23.0, S0, 0, 180):
        k.face((-1.9, 0.02, 0), X, Z, 3.8, 2.72, "noyer", (0.2, 0), pas=1.3, teinte=(0.5, 0.5, 0.5))
        for i in range(4):
            x0 = -1.72 + i * 0.86
            k.baguette(x0 + 0.01, x0 + 0.85, 0.02, 2.44, 0.045)
            k.baguette(x0 + 0.07, x0 + 0.79, 0.06, 0.30, 0.056, bande="mat")
            K.cadre(x0 + 0.12, x0 + 0.74, 0.40, 0.98, 0.050, 1.2, 0.9, "boiserie")
            # Le vitrage, derrière une grille en éventail.
            k.face((x0 + 0.12, -0.050, 1.10), X, Z, 0.62, 1.22, "vitrail", (0.2 + 0.7 * i, 0.4), teinte=(0.32, 0.34, 0.42))
            for u in (0.12, 0.42, 0.72):
                k.baguette(x0 + u, x0 + u + 0.02, 1.10, 2.32, 0.066, bande="poli", bouts=False)
            for z in (1.09, 1.70, 2.31):
                k.baguette(x0 + 0.12, x0 + 0.74, z, z + 0.02, 0.064, bande="poli", bouts=False)
            # Barre de tirage.
            u = x0 + (0.80 if i % 2 == 0 else 0.06)
            k.tube([(u, -0.052, 0.92), (u, -0.105, 0.95), (u, -0.105, 1.45), (u, -0.052, 1.48)], 0.016, 8)
        for u in (-1.90, 1.74):
            k.baguette(u, u + 0.16, 0, 2.50, 0.075)
            k.baguette(u - 0.01, u + 0.17, 0, 0.22, 0.09, feuille="portor", dessus="portor")
            k.baguette(u + 0.055, u + 0.105, 0.26, 2.46, 0.084, bande="poli", bouts=False)
        k.baguette(-1.92, 1.92, 2.46, 2.60, 0.085, bande="chevron")
        k.baguette(-1.95, 1.95, 2.60, 2.70, 0.105)
        with k.pose(0, -0.075, 2.70):
            K.eventail(0.62, 0.24)
        # Une chaîne et son cadenas : on ne sort pas par là.
        s = np.linspace(-1, 1, 11)
        k.tube([(0.14 * q, -0.115, 1.12 - 0.10 * (1 - q * q)) for q in s], 0.012, 6, bande="mat")
        k.pave(-0.035, -0.145, 0.93, 0.035, -0.108, 1.01, "moulures", bande="poli")
    # Paillasson de velours brun, à fleur du dallage.
    k.face((21.4, S0 + 0.26, 0.012), X, Y, 3.2, 1.15, "velours", (0, 0), pas=1.2, teinte=(0.30, 0.24, 0.22))


def registre(x, y, z, rot):
    k = K.k
    with k.pose(x, y, z, rot):
        k.pave(-0.23, -0.16, 0, 0.23, 0.16, 0.014, "velours", teinte=(0.4, 0.2, 0.2), sans="z-")
        for s in (-1, 1):
            k.nappe(np.stack([np.stack([s * np.linspace(0, 0.215, 5), np.full(5, q), 0.016 + 0.018 * np.sin(np.linspace(0.3, math.pi, 5))], 1)[:: s] for q in (0.15, -0.15)][::1]), np.stack([np.stack([np.linspace(0, 0.2, 5), np.full(5, q)], 1) for q in (0, 0.3)]), "ivoire", teinte=(1.15, 1.05, 0.85), double=True)
        k.pave(-0.004, -0.15, 0.014, 0.004, 0.15, 0.022, "moulures", bande="poli", sans="z-")
        k.tube([(0.05, -0.08, 0.040), (0.17, 0.02, 0.044)], 0.004, 5)


def sonnette(x, y, z):
    with K.k.pose(x, y, z):
        K.k.tour([(0.045, 0), (0.045, 0.010), (0.040, 0.014), (0.039, 0.028), (0.028, 0.045), (0.008, 0.052), (0.008, 0.062), (0, 0.064)], 12, bande="poli")


def lampe(x, y, z):
    """Lampe de bureau : pied de laiton, abat-jour d'albâtre. Sa lueur vient du jeu, qui sait si la lampe est allumée."""
    k = K.k
    with k.pose(x, y, z):
        k.tour([(0.075, 0), (0.075, 0.010), (0.030, 0.022), (0.011, 0.040), (0.011, 0.20), (0.018, 0.215), (0, 0.22)], 12, bande="poli")
        for s in (-1, 1):
            k.tour([(0.155, 0.20), (0.150, 0.215), (0.075, 0.300), (0.030, 0.312)][:: s], 14, "ivoire", teinte=(1.05, 0.82, 0.55))
        k.tour([(0.034, 0.308), (0.034, 0.316), (0.010, 0.326), (0, 0.340)], 8, bande="poli")


def comptoir(x0, y0, x1, y1, g, garni=True):
    k = K.k
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        a, e, h = (x1 - x0) / 2, (y1 - y0) / 2, 1.1
        for s, (u, v) in zip((0, 180, 90, -90), ((a, e), (a, e), (e, a), (e, a))):
            with k.pose(rot=s):
                k.baguette(-u - 0.02, u + 0.02, 0, 0.14, 0.02, y=-v, feuille="portor", dessus="portor", bouts=False)
                K.soubassement(-u, u, 0.14, 0.86, v, 1.0 if u > 1 else 0.8)
                k.baguette(-u, u, 0.86, 0.94, 0.012, y=-v, bande="chevron", bouts=False)
                k.baguette(-u, u, 0.94, 1.02, 0.022, y=-v, bouts=False)
                k.baguette(-u - 0.04, u + 0.04, 1.02, 1.045, 0.045, y=-v, bande="poli", bouts=False)
                k.baguette(-u - 0.05, u + 0.05, 1.045, h, 0.05, y=-v, feuille="portor", dessus="portor", bouts=False)
                n = 5 if u > 1 else 2
                for i in range(n):
                    q = -u + (2 * u) * i / (n - 1)
                    if 0 < i < n - 1:
                        k.baguette(q - 0.045, q + 0.045, 0.14, 0.94, 0.030, y=-v)
                        k.baguette(q - 0.012, q + 0.012, 0.20, 0.88, 0.037, y=-v, bande="poli", bouts=False)
        k.face((-a - 0.05, -e - 0.05, h), X, Y, 2 * a + 0.1, 2 * e + 0.1, "portor", (g * 0.7, 0.1), pas=1.0)
        # Une barre de laiton au pied, côté public.
        for q in (-a + 0.3, 0, a - 0.3):
            k.tube([(q, e + 0.02, 0.20), (q, e + 0.10, 0.20)], 0.011, 6)
        k.tube([(-a + 0.15, e + 0.10, 0.20), (a - 0.15, e + 0.10, 0.20)], 0.018, 8)
        if not garni:
            return
        registre(-0.85, 0.0, h, 180 + 6 * (-1) ** g)
        sonnette(0.15, 0.12, h)
        lampe(1.05, 0.05, h)
        with k.avec(detail=True):
            for i in range(5):
                K.carte(-0.25 + 0.075 * i, -0.18 + 0.01 * i, h + 0.002 + 0.0012 * i, 12 * i - 20, i, dos=i == 2)
            for i in range(3):
                with k.pose(0.45 + 0.05 * i, -0.12 + 0.02 * i, h):
                    K.pile_jetons(4 + 5 * i, i)


def casier(x):
    """Derrière la réception : les clés, chacune à son crochet, et du courrier."""
    k = K.k
    r = np.random.default_rng(31)
    with k.pose(x, S0, 0, 180):
        k.pave(-1.42, -0.10, 1.22, 1.42, 0, 2.52, sans="y+", pas=1.0, teinte=(0.55, 0.5, 0.5))
        k.baguette(-1.48, 1.48, 2.52, 2.62, 0.13, bande="oves")
        k.baguette(-1.48, 1.48, 1.14, 1.22, 0.13)
        nx, nz = 12, 5
        w, h = 2.80 / nx, 1.28 / nz
        for i in range(nx + 1):
            k.baguette(-1.40 + i * w - 0.008, -1.40 + i * w + 0.008, 1.22, 2.52, 0.022, y=-0.10, bouts=False)
        for j in range(nz + 1):
            k.baguette(-1.42, 1.42, 1.23 + j * h - 0.008, 1.23 + j * h + 0.008, 0.024, y=-0.10, bouts=False)
        for i in range(nx):
            for j in range(nz):
                u, z = -1.40 + (i + 0.5) * w, 1.23 + j * h
                q = r.random()
                if q < 0.62:
                    with k.pose(u, -0.112, z + h * 0.72):
                        k.pave(-0.004, -0.012, -0.01, 0.004, 0.012, 0, "moulures", bande="poli")
                        k.pave(-0.014, -0.010, -0.115, 0.014, -0.004, -0.02, "moulures", bande="poli" if j % 2 else "mat", sans="z-")
                        with k.avec(detail=True):
                            k.pave(-0.022, -0.012, -0.165, 0.022, -0.002, -0.115, "velours", teinte=(0.9, 0.5, 0.4))
                elif q < 0.85:
                    with k.pose(u, -0.108, z + 0.012, 0, (12, 0)):
                        k.pave(-0.075, -0.008, 0, 0.075, 0.0, 0.11 + 0.05 * r.random(), "ivoire", teinte=(1.0, 0.92, 0.75), sans="z-")


def penderie(x):
    """Au vestiaire : une tablette à chapeaux, une tringle, des manteaux oubliés contre le mur."""
    k = K.k
    r = np.random.default_rng(8)
    drap = [(0.34, 0.30, 0.34), (0.55, 0.30, 0.26), (0.20, 0.20, 0.25), (0.62, 0.52, 0.42), (0.28, 0.24, 0.22), (0.42, 0.20, 0.24)]
    with k.pose(x, S0, 0, 180):
        k.pave(-1.42, -0.22, 2.10, 1.42, 0, 2.14, sans="y+", pas=1.0)
        k.baguette(-1.42, 1.42, 2.075, 2.10, 0.012, y=-0.22, bande="poli", bouts=False)
        k.tube([(-1.38, -0.085, 1.98), (1.38, -0.085, 1.98)], 0.014, 8)
        for q in (-1.38, 0, 1.38):
            k.tube([(q, -0.085, 1.98), (q, -0.085, 2.10)], 0.010, 6)
        u = -1.25
        i = 0
        while u < 1.2:
            w = r.uniform(0.13, 0.17)
            if r.random() < 0.82:
                t = np.array(drap[i % 6]) * r.uniform(1.2, 1.7)
                l, x = r.uniform(0.70, 1.0), u + w / 2
                # Un manteau sur cintre, vu par la manche : l'épaule tombe, le pan reste droit, l'ourlet est plat.
                s, a = np.array([0, 0.04, 0.12, 0.45, 0.8, 1.0]), np.linspace(-1, 1, 7)
                large = np.array([0.10, 0.62, 0.86, 0.94, 1.05, 1.12]) * w / 2
                saille = np.array([0.02, 0.055, 0.070, 0.060, 0.062, 0.066])
                P = np.stack([np.stack([x + a * large[q] + 0.006 * v * np.sin(a * 5 + i), -0.085 - saille[q] * (1 - 0.75 * a * a) - 0.007 * np.cos(a * 11 + i) * v, np.full(7, 1.945 - l * v)], 1) for q, v in enumerate(s)])
                k.nappe(P[::-1], np.stack([np.stack([a * w, np.full(7, l * v)], 1) for v in s])[::-1], "velours", teinte=t, double=True)
                e = 0.012 * math.sin(i * 2.1)
                k.tube([(x, -0.110, 1.88), (x + e, -0.128, 1.80), (x + 1.5 * e, -0.130, 1.55), (x + e, -0.126, 1.945 - 0.72 * l - 0.02)], 0.034, 7, "velours", None, teinte=t * 0.9)
                k.tube([(x, -0.085, 1.94), (x, -0.085, 1.99)], 0.004, 4)
            u += w + r.uniform(0.01, 0.05)
            i += 1
        # Un haut-de-forme, un canotier, un melon.
        for q, f in ((-0.95, 0), (-0.45, 2), (0.25, 1), (0.9, 0)):
            with k.pose(q, -0.115, 2.14):
                if f == 0:
                    k.tour([(0.115, 0), (0.118, 0.006), (0.080, 0.010), (0.074, 0.12), (0.082, 0.135), (0, 0.137)], 14, "velours", teinte=(0.12, 0.12, 0.15), vif=60)
                elif f == 1:
                    k.tour([(0.12, 0), (0.12, 0.008), (0.078, 0.010), (0.076, 0.070), (0, 0.072)], 14, "ivoire", teinte=(1.0, 0.80, 0.50), vif=40)
                else:
                    k.tour([(0.105, 0.008), (0.108, 0.014), (0.080, 0.008), (0.078, 0.05), (0.055, 0.095), (0, 0.108)], 14, "velours", teinte=(0.30, 0.22, 0.18))


def jardiniere(x0, y0, x1, y1):
    """Une vasque de marbre à gorge de laiton, et un vrai massif : kentias au milieu, feuilles larges autour, quelques arums."""
    k = K.k
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        a, e, h = (x1 - x0) / 2, (y1 - y0) / 2, 0.6
        for s, (u, v) in zip((0, 180, 90, -90), ((a, e), (a, e), (e, a), (e, a))):
            with k.pose(rot=s):
                k.baguette(-u - 0.02, u + 0.02, 0, 0.11, 0.02, y=-v, feuille="portor", dessus="portor", bouts=False)
                k.face((-u + 0.03, -v + 0.03, 0.11), X, Z, 2 * u - 0.06, 0.30, "ivoire", (0.2 + s * 0.01, 0.1), pas=0.7, teinte=(0.85, 0.80, 0.72))
                k.baguette(-u + 0.02, u - 0.02, 0.41, 0.49, 0.012, y=-v + 0.02, bande="cannelures", bouts=False)
                k.baguette(-u - 0.03, u + 0.03, 0.49, h, 0.03, y=-v, feuille="portor", dessus="portor", bouts=False)
                k.face((-u - 0.03, -v - 0.03, h), X, Y, 2 * u + 0.06, 0.13, "portor", (0.4, 0.2), pas=0.8)
                k.baguette(-u + 0.10, u - 0.10, h - 0.01, h + 0.008, 0.012, y=-v + 0.11, bande="poli", bouts=False)
                n = 5 if u > 0.9 else 3
                with k.avec(detail=True):
                    for i in range(n):
                        with k.pose(-u + 2 * u * (i + 0.5) / n, -v + 0.028, 0.15):
                            K.eventail(0.12, 0.17)
        k.face((-a + 0.10, -e + 0.10, 0.555), X, Y, 2 * a - 0.2, 2 * e - 0.2, "tapis", teinte=(0.26, 0.20, 0.17))
        # Trois genres : les hautes au centre, les larges au bord.
        for i, (x, y, g) in enumerate(((-0.45, 0.10, 0), (0.15, -0.12, 3), (0.60, 0.16, 6), (-0.75, -0.38, 2), (-0.30, -0.42, 5), (0.32, -0.44, 8), (0.76, -0.34, 11), (-0.72, 0.42, 14), (-0.12, 0.42, 17), (0.36, 0.45, 20), (0.80, 0.40, 23))):
            K.plante(x, y, 0.55, g)
        r = np.random.default_rng(4)
        for x, y in ((-0.55, -0.20), (-0.05, 0.18), (0.45, -0.22), (0.05, -0.36), (0.66, 0.02)):
            t = r.uniform(0.34, 0.46)
            k.tube([(x, y, 0.55), (x + 0.02, y, 0.55 + t * 0.6), (x + 0.05, y - 0.01, 0.55 + t)], 0.006, 5, "ivoire", None, teinte=(0.12, 0.2, 0.09))
            # Arum : un cornet ouvert d'ivoire, un trait d'or.
            n = 10
            w = np.linspace(0, math.tau, n + 1)
            P = np.stack([np.stack([x + 0.05 + q * (0.012 + 0.045 * np.cos(w) * 0.8), y - 0.01 + q * 0.040 * np.sin(w), 0.55 + t + q * (0.075 + 0.035 * np.cos(w))], 1) for q in (0.15, 0.6, 1.0)])
            k.nappe(P, np.stack([np.stack([w * 0.02, np.full(n + 1, 0.3 + 0.05 * q)], 1) for q in range(3)]), "ivoire", double=True, teinte=(1.25, 1.18, 1.05))
            k.tube([(x + 0.055, y - 0.01, 0.55 + t + 0.01), (x + 0.062, y - 0.01, 0.55 + t + 0.075)], 0.006, 5)


def entree():
    sol()
    pourtour(W0, S0, W1, N0, NUS, mur)
    plafond(W0, S0, W1, N0)
    porte()
    ici = (W0, S0, W1, 8.0)
    for p in K.PLAN.meubles("paravent", PARAVENTS, ici, 0):
        K.paravent(*p)
    for g, b in enumerate(K.PLAN.meubles("bac", BACS, ici, 0)):
        K.bac(*b, 7 + g if g < len(BACS) else 50 + g)
    for g, c in enumerate(K.PLAN.meubles("comptoir", COMPTOIRS, ici, 0)):
        comptoir(*c, g)
    casier(16.0)
    penderie(30.0)
    jardiniere(*JARDINIERE)
