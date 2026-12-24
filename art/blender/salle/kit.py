"""
La grande salle du casino, d'un seul tenant : murs, paravents, scène, colonnes, escaliers, tables, plafond, lustres, et ce que les gens ont laissé.
Tout suit les volumes de packages/shared/src/games/theheist/maps.ts (casino) : rien ici n'arrête personne, rien ne dépasse d'un couvert de plus de quelques centimètres.
Blender calcule ensuite, sommet par sommet, les creux (partout) et la lumière des lustres (seulement au-dessus de 2,6 m, où personne ne se tient).

    blender --background --python kit.py -- [--sans-cuisson] [--autour] [--vue=<image.png>]
`--autour` ne refait que l'entrée, les ailes et le côté service : une minute.
Écrit /atelier/models/salle/casino.glb (la grande salle), autour.glb (l'entrée, les ailes, le côté service), lustre.glb, et caisse.glb (le meuble d'une vitrine).
"""
import json
import math
import struct
import sys
import time
from pathlib import Path

import numpy as np

ICI = Path(__file__).parent
sys.path.insert(0, str(ICI))
from outils import BANDES, COTES, FEUILLES, X, Y, Z, Kit  # noqa: E402
import maquette  # noqa: E402
from plan import Maconnerie, Plan, batit_neuf, encadre  # noqa: E402

opt = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
k = Kit()
PLAN = Plan(('grande',))
rng = np.random.default_rng(12)
#: Hauteur où la lumière des appliques commence à se poser sur les murs, et celle où elle est pleine.
SOIE, PLEIN = 2.20, 2.85
G, D, S_, N_ = 12.15, 33.85, 8.15, 27.85  # faces des murs : ouest, est, sud, nord
OR_SOURD, NOIR = (0.55, 0.5, 0.45), (0.10, 0.09, 0.09)


# --- Sol ----------------------------------------------------------------------------------------------------
def sol():
    # Le salon central est en parquet, bordé de portor et de laiton ; autour, la moquette et sa bordure.
    a, b, c, d = 19.08, 26.92, 11.28, 21.42
    t = 0.24
    H = 0.004
    for x0, x1, y0, y1 in ((G, a, S_, N_), (b, D, S_, N_), (a, b, S_, c), (a, b, d, N_)):
        k.face((x0, y0, H), X, Y, x1 - x0, y1 - y0, "tapis", (x0, y0), pas=0.55)
    k.face((a + t, c + t, H), X, Y, b - a - 2 * t, d - c - 2 * t, "parquet", (a, c), pas=0.55)
    for x0, y0, lx, ly in ((a, c, b - a, t), (a, d - t, b - a, t), (a, c + t, t, d - c - 2 * t), (b - t, c + t, t, d - c - 2 * t)):
        k.face((x0, y0, H), X, Y, lx, ly, "portor", (x0, y0), pas=0.6)
    for x0, x1, y0, y1 in ((a + t - 0.02, b - t + 0.02, c + t - 0.012, c + t + 0.012), (a + t - 0.02, b - t + 0.02, d - t - 0.012, d - t + 0.012)):
        k.face((x0, y0, H + 0.003), X, Y, x1 - x0, y1 - y0, "moulures", bande="poli")
    for x in (a + t, b - t):
        k.face((x - 0.012, d - t, H + 0.003), -Y, X, d - c - 2 * t, 0.024, "moulures", bande="poli")
    # Bordure de tapis le long des murs, coupée aux portes.
    e, w = 0.10, 0.34
    for rot, long_, orig, trous in murs_salle():
        with k.pose(*orig, 0, rot):
            for x0, x1 in vides(0, long_, [(p, q) for p, q, z0, z1 in trous if z0 == 0 and z1 > 1.5]):
                k.face((x0, -e - w, H + 0.003), X, Y, x1 - x0, w, "moulures", (x0, 0), bande="bordure", pas=1.2)


# --- Murs ---------------------------------------------------------------------------------------------------
# Chaque mur vu de la salle : x de gauche à droite. rotation, longueur, origine, ouvertures (x0, x1, z0, z1).
#: Les cloisons du rez-de-chaussée, dans maps.ts.
CLOISONS = ("salon", "coulisse", "mur")


def murs_salle():
    """Les quatre murs de la salle : rotation, longueur, origine, trous (début, fin, bas, haut)."""
    murs = []
    for rot, axe, plan, a, b, orig, u in ((0, "x", 28.0, G, D, (G, N_), lambda v: v - G), (180, "x", 8.0, G, D, (D, S_), lambda v: D - v),
                                          (90, "y", 12.0, S_, N_, (G, S_), lambda v: v - S_), (-90, "y", 34.0, S_, N_, (D, N_), lambda v: N_ - v)):
        murs.append((rot, b - a, orig, sorted((*sorted((u(p), u(q))), z0, z1) for p, q, z0, z1 in PLAN.passages(axe, plan, a, b, CLOISONS))))
    return murs




def vides(a, b, trous):
    """Ce qui reste de [a, b] entre les trous."""
    out, x = [], a
    for p, q in sorted(trous):
        if min(p, b) > x:
            out.append((x, min(p, b)))
        x = max(x, q)
    if x < b:
        out.append((x, b))
    return out


def travees(l, w):
    n = max(1, round(l / w))
    return n, l / n


def soubassement(x0, x1, z0=0.12, z1=1.02, out=0.014, large=1.2):
    """Panneaux de boiserie : la feuille est étirée pour tomber juste."""
    n, w = travees(x1 - x0, large)
    for i in range(n):
        cadre(x0 + i * w, x0 + (i + 1) * w, z0, z1, out, 1.2, 0.9, "boiserie")


def cadre(x0, x1, z0, z1, out, lu, lv, feuille):
    """Un panneau dans son cadre : découpé près des bords, pour que l'ombre des angles y reste et n'assombrisse pas le milieu."""
    s, t = np.meshgrid([0, 0.07, 0.93, 1], [0, 0.09, 0.91, 1])
    s, t = s.ravel(), t.ravel()
    q = (np.arange(3)[:, None] * 4 + np.arange(3)[None]).ravel()
    p = np.stack([x0 + (x1 - x0) * s, np.full(16, -out), z0 + (z1 - z0) * t], 1)
    k.mail(p, np.broadcast_to((0, -1, 0), (16, 3)), np.stack([s * lu, t * lv], 1), feuille, np.concatenate([np.stack([q, q + 1, q + 5], 1), np.stack([q, q + 5, q + 4], 1)]))


def pilastre(x, z0, z1, w=0.24):
    if z0 < 0.5:
        k.baguette(x - w / 2 - 0.03, x + w / 2 + 0.03, 0, 0.16, 0.060, feuille="portor", dessus="portor")
    k.baguette(x - w / 2, x + w / 2, z0, z1, 0.042)
    k.face((x - w / 2 + 0.045, -0.0445, z0 + 0.12), X, Z, w - 0.09, z1 - z0 - 0.24, "moulures", bande=None, uv=(0, 0)) if False else None
    # Trois joncs de laiton.
    for q in (-0.05, 0, 0.05):
        k.baguette(x + q - 0.009, x + q + 0.009, z0 + 0.14, z1 - 0.10, 0.052, bande="poli", bouts=False)
    k.baguette(x - w / 2 - 0.02, x + w / 2 + 0.02, z1 - 0.07, z1, 0.062, bande="perles")


def mur(rot, l, orig, trous):
    with k.pose(*orig, 0, rot):
        portes = [(p, q) for p, q, z0, z1 in trous if z0 == 0 and z1 > 1.5]
        bas = [(p - 0.06, q + 0.06) for p, q, z0, z1 in trous if z0 == 0]
        marge = [(p - 0.16, q + 0.16) for p, q in portes]
        passe = [(p - 0.07, q + 0.07) for p, q, z0, z1 in trous if z0 > 0]
        # Plinthe, boiserie, cimaise.
        for x0, x1 in vides(0, l, bas + marge):
            k.baguette(x0, x1, 0, 0.13, 0.030, feuille="portor", dessus="portor", pas=1.0)
        for x0, x1 in vides(0, l, bas + marge + passe):
            soubassement(x0, x1)
        for x0, x1 in vides(0, l, marge + passe):
            k.baguette(x0, x1, 1.02, 1.06, 0.040)
            k.baguette(x0, x1, 1.06, 1.10, 0.030, bande="perles")
        # Soie murale, en travées encadrées de noyer, un pilastre entre deux.
        for x0, x1 in vides(0, l, marge):
            n, w = travees(x1 - x0, 2.5)
            coupe = [p for p in passe if p[0] < x1 and p[1] > x0]
            for i in range(n):
                a, b = x0 + i * w + (0.12 if n > 1 or w > 1 else 0), x0 + (i + 1) * w - (0.12 if n > 1 or w > 1 else 0)
                if coupe and coupe[0][0] < b and coupe[0][1] > a:
                    for u0, u1, z0, z1 in ((a, coupe[0][0], 1.1, 2.72), (coupe[0][1], b, 1.1, 2.72), (max(a, coupe[0][0]), min(b, coupe[0][1]), 2.08, 2.72)):
                        if u1 > u0:
                            k.face((u0, -0.0125, z0), X, Z, u1 - u0, z1 - z0, "damas", (u0, z0), pas=0.6)
                    continue
                # Au-dessus de la tête des joueurs, les coquilles d'albâtre éclairent la soie vers le haut ; dessous, seules comptent les lampes des règles.
                k.face((a, -0.0125, 1.10), X, Z, b - a, SOIE - 1.10, "damas", (a, 1.1), pas=0.6)
                with k.avec(haut=True):
                    k.face((a, -0.0125, SOIE), X, Z, b - a, 2.72 - SOIE, "damas", (a, SOIE), pas=0.13)
                if b - a > 0.6:
                    with k.avec(detail=True):
                        for z in (1.17, 2.62):
                            k.baguette(a + 0.05, b - 0.05, z, z + 0.035, 0.022, bande="poli")
                        for u in (a + 0.05, b - 0.085):
                            k.baguette(u, u + 0.035, 1.205, 2.62, 0.022, bande="poli", bouts=False)
            if x1 - x0 > 1:
                for i in range(n + 1):
                    u = min(max(x0 + i * w, x0 + 0.12), x1 - 0.12)
                    if not any(p - 0.1 < u < q + 0.1 for p, q in passe):
                        # Au-dessus d'une bouche basse, il s'arrête à la cimaise : sans lui, l'ancien mur se verrait entre deux soies.
                        pilastre(u, 1.10 if any(p - 0.1 < u < q + 0.1 for p, q in bas) else 0.13, 2.72)
        # Encadrement des portes.
        for (p, q, z0, z1) in trous:
            # La tranche du mur, dans l'ouverture : 30 cm de noyer de chaque côté, et dessus.
            if z1 > 1.5:
                k.face((p + 0.006, 0.0, z0), Y, Z, 0.30, z1 - z0, "noyer", (0.1, z0), couche=True)
                k.face((q - 0.006, 0.30, z0), -Y, Z, 0.30, z1 - z0, "noyer", (0.5, z0), couche=True)
                k.face((p, 0.30, z1 - 0.006), X, -Y, q - p, 0.30, "noyer", (p, 0.2))
            if z0 == 0 and z1 > 1.5:
                for u in (p - 0.16, q):
                    k.baguette(u, u + 0.16, 0.0, z1, 0.055)
                    k.baguette(u - 0.01, u + 0.17, 0.0, 0.22, 0.075, feuille="portor", dessus="portor")
                    k.baguette(u + 0.055, u + 0.105, 0.26, z1 - 0.04, 0.064, bande="poli", bouts=False)
                if z1 < 2.7:
                    k.baguette(p - 0.18, q + 0.18, z1, z1 + 0.12, 0.070, bande="chevron")
                    k.baguette(p - 0.22, q + 0.22, z1 + 0.12, z1 + 0.18, 0.095)
                    # Entre le linteau et la frise, pas de mur nu.
                    k.face((p - 0.16, -0.012, z1 + 0.18), X, Z, q - p + 0.32, 2.72 - z1 - 0.18, "noyer", (p, 0.4), pas=0.4)
                    # Un fronton : éventail de laiton.
                    with k.pose((p + q) / 2, -0.03, z1 + 0.18):
                        eventail(0.42, 0.17)
            elif z0 == 0:
                k.baguette(p - 0.06, q + 0.06, 1.02, 1.10, 0.034, bande="poli")
            else:
                for u in (p - 0.07, q):
                    k.baguette(u, u + 0.07, z0 - 0.05, z1 + 0.07, 0.045)
                k.baguette(p - 0.10, q + 0.10, z1, z1 + 0.08, 0.06, bande="perles")
                k.baguette(p - 0.12, q + 0.12, z0 - 0.09, z0, 0.10, bande="poli")
        # Entablement, au-dessus des portes : chevrons, puis la frise dorée et le nez de la mezzanine. Là-haut, la lumière des lustres.
        hautes = [(p - 0.16, q + 0.16) for p, q, z0, z1 in trous if z1 > 2.7]
        for x0, x1 in vides(0, l, [(p, q) for p, q in hautes]):
            k.baguette(x0, x1, 2.72, 2.84, 0.05, bande="chevron", pas=1.0)
        with k.avec(haut=True):
            k.baguette(0, l, 2.84, 3.02, 0.075, pas=0.7)
            k.baguette(0, l, 3.02, 3.24, 0.10, bande="frise", pas=0.5)
            k.baguette(0, l, 3.24, 3.33, 0.15, bande="oves", pas=0.7)
            k.baguette(0, l, 3.33, 3.40, 0.17, pas=0.7)
            k.baguette(0, l, 3.40, 3.60, 0.185, feuille="portor", dessus="portor", pas=0.5)
            k.baguette(0, l, 3.585, 3.615, 0.20, bande="poli", pas=0.7)
            with k.avec(detail=True):
                # Modillons sous le nez.
                n = round(l / 0.62)
                for i in range(n):
                    u = (i + 0.5) * l / n
                    k.pave(u - 0.045, -0.165, 3.40, u + 0.045, -0.02, 3.44, sans="z+ y+", teinte=(1.6, 1.5, 1.4))


def sol_balcon():
    """La même moquette à l'étage, autour des deux puits."""
    H = 3.605
    for x0, y0, x1, y1 in ((0.6, 0.6, 12, 4.4), (0.6, 4.4, 4.4, 5.6), (5.6, 4.4, 12, 5.6), (0.6, 5.6, 12, 30.95), (34, 0.6, 45.4, 4.4), (34, 4.4, 40.4, 5.6), (41.6, 4.4, 45.4, 5.6), (34, 5.6, 45.4, 30.95), (12, 0.6, 34, 7.97), (12, 28.03, 34, 30.95)):
        k.face((x0, y0, H), X, Y, x1 - x0, y1 - y0, "tapis", (x0, y0), pas=1.6)


def balcon():
    """Les murs de la mezzanine, qu'on voit d'en bas : boiserie et soie, sans moulure lourde. Des joueurs s'y tiennent : la lumière y reste celle des règles."""
    a, b, c, d = 0.6, 45.4, 0.6, 30.95
    for rot, orig, l, trous in ((0, (a, d), b - a, [(15.3 - a, 0.75), (32 - a, 0.75), (28.25 - a, 0.6)]), (180, (b, c), b - a, [(b - 19, 0.75), (b - 27, 0.75)]), (90, (a, c), d - c, []), (-90, (b, d), d - c, [])):
        with k.pose(*orig, 3.6, rot):
            for x0, x1 in vides(0, l, [(x - e, x + e) for x, e in trous]):
                k.baguette(x0, x1, 0, 0.12, 0.02, feuille="portor", dessus="portor", pas=2.0)
                soubassement(x0, x1, 0.12, 0.92, 0.010, 1.1)
                k.baguette(x0, x1, 0.92, 0.98, 0.03, bande="perles", pas=2.0)
            for x0, x1 in vides(0, l, [(x - 0.6, x + 0.6) for x, e in trous if e < 0.7]):
                k.face((x0, -0.0125, 0.98), X, Z, x1 - x0, 1.17, "damas", (x0, 0.98), pas=1.17)
            for x, e in trous:
                if e < 0.7:
                    # Au-dessus de la bouche des combles.
                    k.baguette(x - 0.62, x + 0.62, 1.02, 1.10, 0.03)
                    k.face((x - 0.6, -0.0125, 1.10), X, Z, 1.2, 1.05, "damas", (x - 0.6, 1.10), pas=1.05)
            k.baguette(0, l, 2.10, 2.15, 0.02, bande="poli", pas=2.0)


def eventail(r, h, n=9, ep=0.02):
    """Palmette en éventail, dressée, dorée."""
    for i in range(n):
        a = math.pi * (i + 0.5) / n
        l = 0.75 + 0.25 * math.sin(a)
        da = math.pi / n * 0.42
        q = [(0.18 * r * math.cos(a), 0.18 * h * math.sin(a)), (r * l * math.cos(a - da), h * l * math.sin(a - da)), (1.06 * r * l * math.cos(a), 1.06 * h * l * math.sin(a)), (r * l * math.cos(a + da), h * l * math.sin(a + da))]
        c = (0.62 * r * l * math.cos(a), 0.62 * h * l * math.sin(a))
        p = np.array([(x, -0.002, z) for x, z in q] + [(c[0], -ep, c[1])])
        for u, v in ((0, 1), (1, 2), (2, 3), (3, 0)):
            t = p[[u, v, 4]]
            m = np.cross(t[1] - t[0], t[2] - t[0])
            k.mail(t, np.broadcast_to(m / np.linalg.norm(m), (3, 3)), [(0, 0.57), (0.05, 0.57), (0.02, 0.59)], "moulures", [(0, 1, 2)])


# --- Paravents ----------------------------------------------------------------------------------------------
#: Où est la salle, et ce qu'elle contient. Ces listes disent dans quel ordre les pièces ont été tirées ; les places viennent de maps.ts.
SALLE, MILIEU = (12, 8, 34, 28), (23.0, 18.0)
ILOTS = [(13.6, 15.8, 14.6, 19.6), (31.4, 15.6, 32.4, 19.4), (24.6, 26.0, 28.4, 26.9)]
BACS = [(16.0, 11.4, 18.2, 11.9), (15.4, 22.6, 17.8, 23.1), (28.0, 11.5, 30.2, 12.0), (28.0, 23.8, 30.0, 24.3), (20.6, 25.2, 21.1, 27.0)]
COLONNES = [(14.6, 10.6), (31.4, 12.6), (14.6, 23.6), (31.4, 25.4)]
TABLES = [(17.1, 21.0), (29.1, 14.8), (23.0, 9.85), (23.0, 24.2)]
PARAVENTS = [(18.92, 10.2, 19.08, 14.0), (18.92, 15.6, 19.08, 18.8), (18.92, 20.4, 19.08, 23.4), (26.92, 13.2, 27.08, 16.4), (26.92, 18.0, 27.08, 21.5), (26.92, 23.1, 27.08, 25.4),
             (19.0, 11.12, 20.6, 11.28), (22.2, 11.12, 23.8, 11.28), (25.4, 11.12, 27.0, 11.28), (19.0, 21.42, 21.0, 21.58), (22.6, 21.42, 25.4, 21.58), (15.8, 17.32, 18.9, 17.48),
             (27.1, 17.12, 30.0, 17.28), (15.12, 9.6, 15.28, 12.0), (30.52, 22.0, 30.68, 24.4), (20.5, 13.52, 22.38, 13.68), (23.62, 13.52, 25.5, 13.68)]


def panneau_velours(x0, x1, z0, z1, out):
    """Velours capitonné : un nombre entier de losanges."""
    n, m = max(1, round((x1 - x0) / 0.225)), max(1, round((z1 - z0) / 0.3))
    cadre(x0, x1, z0, z1, out, n * 0.225, m * 0.3, "velours")


def paravent(x0, y0, x1, y1, bas=0.0):
    """`bas` : le même, sans son soubassement, au-dessus d'une vitrine à deux faces."""
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    v0 = bas + 0.05 if bas else 1.05
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        h = l / 2
        if not bas:
            k.pave(-h, -e - 0.022, 0, h, e + 0.022, 0.12, "portor", sans="z-")
        for s in (0, 180):
            with k.pose(rot=s):
                n, w = travees(l, 1.2)
                if bas:
                    k.baguette(-h, h, bas - 0.02, v0, e + 0.030, y=0.0, bande="perles", bouts=False)
                else:
                    soubassement(-h, h, 0.12, 0.98, e + 0.002, 1.2)
                    k.baguette(-h, h, 0.98, 1.02, e + 0.022, y=0.0, bande="perles", bouts=False)
                    k.baguette(-h, h, 1.02, 1.05, e + 0.030, y=0.0)
                for i in range(n):
                    a, b = -h + i * w + 0.04, -h + (i + 1) * w - 0.04
                    panneau_velours(a, b, v0, 1.96, e + 0.004)
                    with k.avec(detail=True):
                        k.baguette(a, b, v0, v0 + 0.018, 0.012, y=-e - 0.004, bande="poli", bouts=False)
                        k.baguette(a, b, 1.942, 1.96, 0.012, y=-e - 0.004, bande="poli", bouts=False)
                for i in range(n + 1):
                    u = -h + i * w
                    u0, u1 = max(-h, u - 0.04), min(h, u + 0.04)
                    k.baguette(u0, u1, bas or 0.12, 1.96, 0.024, y=-e, bouts=0 < i < n)
                k.baguette(-h, h, 1.96, 2.04, e + 0.020)
                k.baguette(-h - 0.01, h + 0.01, 2.04, 2.075, e + 0.034, bande="poli")
        k.pave(-h - 0.02, -e - 0.028, 2.07, h + 0.02, e + 0.028, 2.10, sans="z-")
        for s in (-1, 1):
            # Bouts : un champ de noyer, un jonc de laiton, une pomme tournée.
            k.pave(s * h - 0.018, -e - 0.012, bas or 0.12, s * h + 0.018, e + 0.012, 2.07, sans="z- z+")
            k.pave(s * (h + 0.018) - 0.006, -0.012, bas or 0.2, s * (h + 0.018) + 0.006, 0.012, 1.94, "moulures", bande="poli", sans="z- z+")
            if bas:
                continue
            with k.pose(s * (h - 0.04), 0, 2.10):
                k.tour([(0.034, 0), (0.034, 0.008), (0.016, 0.016), (0.016, 0.022), (0.028, 0.034), (0.031, 0.048), (0.020, 0.064), (0.006, 0.075), (0, 0.078)], 10, bande="poli")


def caisse():
    """
    Le meuble du caissier, sans sa mallette ni ses jetons, 1,20 × 0,60 × 1,10 m : boiserie, dessus de jeu, dais sur quatre colonnettes. Deux façades pareilles.
    Les voyants de la serrure se posent à 0,31 m du milieu, à 0,62 m du sol : le bandeau reste lisse là.
    """
    k.pave(-0.56, -0.26, 0, 0.56, 0.26, 0.08, "portor", sans="z- z+")
    for s in (0, 180):
        with k.pose(rot=s):
            k.baguette(-0.575, 0.575, 0.08, 0.115, 0.016, y=-0.275, bande="poli", bouts=False)
            cadre(-0.53, 0.53, 0.115, 0.575, 0.272, 1.2, 0.9, "boiserie")
            for u in (-0.555, 0.555):
                k.pave(u - 0.027, -0.29, 0.08, u + 0.027, -0.23, 0.585, sans="z- z+ y+")
                with k.avec(detail=True):
                    k.baguette(u - 0.006, u + 0.006, 0.15, 0.54, 0.008, y=-0.29, bande="poli", bouts=False)
            k.baguette(-0.6, 0.6, 0.575, 0.65, 0.025, y=-0.275)
            k.baguette(-0.59, 0.59, 0.548, 0.575, 0.018, y=-0.275, bande="perles", bouts=False)
            # Le dais : une moulure, un filet de laiton.
            k.baguette(-0.6, 0.6, 1.035, 1.085, 0.030, y=-0.27, bande="oves", bouts=False)
            k.baguette(-0.6, 0.6, 1.085, 1.10, 0.030, y=-0.27, bande="poli", bouts=False)
    for s in (-90, 90):
        with k.pose(rot=s):
            k.face((-0.24, -0.572, 0.08), X, Z, 0.48, 0.50, "noyer", (0.2, 0.1))
            k.baguette(-0.275, 0.275, 0.575, 0.65, 0.025, y=-0.575, bouts=False)
            k.baguette(-0.30, 0.30, 1.035, 1.085, 0.030, y=-0.57, bande="oves", bouts=False)
            k.baguette(-0.30, 0.30, 1.085, 1.10, 0.030, y=-0.57, bande="poli", bouts=False)
            k.tube([(-0.255, -0.555, 0.86), (0.255, -0.555, 0.86)], 0.010, 5)
    k.face((-0.6, -0.3, 0.65), X, Y, 1.2, 0.6, "noyer", (0.1, 0.3))
    k.face((-0.545, -0.245, 0.658), X, Y, 1.09, 0.49, "jeu", (0.2, 0.2))
    k.face((-0.6, 0.3, 1.036), X, -Y, 1.2, 0.6, "noyer", (0.1, 0.3))
    k.face((-0.6, -0.3, 1.10), X, Y, 1.2, 0.6, "noyer", (0.4, 0.1))
    for x in (-0.555, 0.555):
        for y in (-0.255, 0.255):
            with k.pose(x, y, 0.65):
                k.tour([(0.026, 0), (0.026, 0.012), (0.012, 0.024), (0.012, 0.362), (0.024, 0.374), (0.024, 0.386)], 8, bande="poli")


# --- Îlots : meubles de change ------------------------------------------------------------------------------
def ilot(x0, y0, x1, y1, h=1.75):
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        a = l / 2
        k.pave(-a - 0.02, -e - 0.02, 0, a + 0.02, e + 0.02, 0.12, "portor", sans="z-")
        k.pave(-a + 0.05, -e + 0.05, h - 0.05, a - 0.05, e - 0.05, h - 0.02, sans="z-")
        k.pave(-a + 0.22, -e + 0.16, 0.92, a - 0.22, e - 0.16, h - 0.1, sans="z- z+", teinte=(0.35, 0.32, 0.3))
        for s in (0, 180):
            with k.pose(rot=s):
                soubassement(-a, a, 0.12, 0.84, e, 1.27)
                k.baguette(-a, a, 0.84, 0.92, 0.028, y=-e, bande="chevron")
                k.face((-a, -e - 0.028, 0.921), X, Y, 2 * a, 0.20, "noyer", (0.3, 0.1))
                k.baguette(-a, a, h - 0.12, h - 0.03, 0.03, y=-e, bande="oves")
                k.baguette(-a - 0.01, a + 0.01, h - 0.03, h + 0.012, 0.05, y=-e)
                n, w = travees(2 * a, 0.95)
                for i in range(n + 1):
                    u = min(max(-a + i * w, -a + 0.035), a - 0.035)
                    k.pave(u - 0.035, -e - 0.012, 0.92, u + 0.035, -e + 0.16, h - 0.12, sans="z- z+ y+")
                    k.baguette(u - 0.008, u + 0.008, 0.96, h - 0.15, 0.012, y=-e - 0.012, bande="poli", bouts=False)
                # Derrière la grille de laiton : une tablette, des boîtes à jetons, des registres, des flacons.
                k.pave(-a + 0.05, -e + 0.02, 1.28, a - 0.05, -e + 0.16, 1.30, sans="y+")
                with k.avec(detail=True):
                    for i in range(n):
                        u0, u1 = -a + i * w + 0.045, -a + (i + 1) * w - 0.045
                        garnit(u0, u1, 0.925, 0.33, -e + 0.085, i + s // 90)
                        garnit(u0, u1, 1.30, 0.30, -e + 0.085, i + 2 + s // 90)
                        # Croisillons.
                        m = 3
                        for q in range(m):
                            c0, c1 = u0 + (u1 - u0) * q / m, u0 + (u1 - u0) * (q + 1) / m
                            k.tube([(c0, -e + 0.004, 0.93), (c1, -e + 0.004, h - 0.13)], 0.0035, 3)
                            k.tube([(c1, -e + 0.002, 0.93), (c0, -e + 0.002, h - 0.13)], 0.0035, 3)
            for v in (-1, 1):
                pass
        for s in (-90, 90):
            with k.pose(rot=s):
                soubassement(-e, e, 0.12, 0.84, a, 1.2)
                k.baguette(-e, e, 0.84, 0.92, 0.028, y=-a, bande="chevron")
                panneau_velours(-e, e, 0.92, h - 0.12, a - 0.002)
                k.baguette(-e, e, h - 0.12, h - 0.03, 0.03, y=-a, bande="oves")
                k.baguette(-e - 0.05, e + 0.05, h - 0.03, h + 0.012, 0.05, y=-a)


def garnit(x0, x1, z, h, y, g):
    r = np.random.default_rng(100 + g * 7)
    u = x0 + 0.02
    while u < x1 - 0.09:
        genre = r.integers(0, 4)
        if genre == 0:
            for i in range(int(r.integers(3, 6))):
                w, t = r.uniform(0.025, 0.045), r.uniform(0.18, min(0.27, h - 0.02))
                if u + w > x1:
                    break
                k.pave(u, y - 0.055, z, u + w - 0.002, y + 0.06, z + t, "jeu", uv=(0.2 + 0.06 * i, 1.2), sans="z- y+", teinte=[(1.2, 0.7, 0.6), (0.7, 0.6, 0.9), (1.5, 1.2, 0.8), (0.5, 0.45, 0.45)][int(r.integers(0, 4))])
                u += w
            u += 0.02
        elif genre == 1:
            with k.pose(u + 0.045, y, z):
                flacon(r.uniform(0.2, min(0.28, h - 0.01)), [(0.9, 0.5, 0.25), (1.3, 0.9, 0.4), (0.45, 0.2, 0.2)][int(r.integers(0, 3))])
            u += 0.10
        elif genre == 2:
            for i in range(3):
                with k.pose(u + 0.03 + i * 0.047, y - 0.01 + 0.01 * i, z):
                    pile_jetons(int(r.integers(6, 22)), int(r.integers(0, 8)))
            u += 0.17
        else:
            k.pave(u, y - 0.05, z, u + 0.16, y + 0.05, z + 0.12, "moulures", bande="mat", sans="z- y+")
            k.pave(u - 0.004, y - 0.054, z + 0.12, u + 0.164, y + 0.05, z + 0.135, sans="z- y+")
            u += 0.19


def flacon(h, teinte, plein=True):
    r = 0.036
    with k.avec(teinte=teinte):
        k.tour([(r, 0), (r, h * 0.55), (r * 0.9, h * 0.62), (r * 0.36, h * 0.74), (r * 0.33, h * 0.95), (r * 0.42, h * 0.955), (r * 0.42, h), (0, h)], 8, "ivoire")
    k.tour([(r + 0.0008, h * 0.16), (r + 0.0008, h * 0.42)], 8, "ivoire", teinte=(1, 0.95, 0.8))


def pile_jetons(n, c, r=0.0195, e=0.0033):
    """Pile de jetons, un peu de travers : la tranche, le dessus imprimé."""
    i, j = c % 4, c // 4
    u0, v0 = 1.5 + i * 0.125, 1.5 + j * 0.125
    a = np.linspace(0, math.tau, 11)
    z = n * e
    p = np.concatenate([np.stack([r * np.cos(a), r * np.sin(a), np.full(11, q)], 1) for q in (0, z)])
    t = np.tile(np.stack([np.cos(a), np.sin(a), 0 * a], 1), (2, 1))
    # La tranche lit le bord d'un jeton : ses marques claires tournent.
    q = np.arange(10)
    uv = np.concatenate([np.stack([u0 + 0.0625 + 0.055 * np.cos(a * 1 + w), v0 + 0.0625 + 0.055 * np.sin(a * 1 + w)], 1) for w in (0, 0.0)])
    k.mail(p, t, uv, "jeu", np.concatenate([np.stack([q, q + 1, q + 12], 1), np.stack([q, q + 12, q + 11], 1)]))
    k.mail(np.concatenate([p[11:21], [(0, 0, z)]]), np.broadcast_to((0, 0, 1), (11, 3)), np.concatenate([np.stack([u0 + 0.0625 + 0.062 * np.cos(a[:10]), v0 + 0.0625 + 0.062 * np.sin(a[:10])], 1), [(u0 + 0.0625, v0 + 0.0625)]]), "jeu", [(x, (x + 1) % 10, 10) for x in range(10)])


def carte(x, y, z, rot, c, dos=False, bascule=0.0):
    i, j = (3, 2) if dos else (c % 3, 2 + c % 2)
    u, v = 1.5 + i * 0.125, 1.5 + j * 0.125
    with k.pose(x, y, z, rot, (bascule, 0)):
        k.mail([(-0.031, -0.044, 0), (0.031, -0.044, 0), (0.031, 0.044, 0), (-0.031, 0.044, 0)], np.broadcast_to((0, 0, 1), (4, 3)), [(u + 0.002, v + 0.002), (u + 0.123, v + 0.002), (u + 0.123, v + 0.123), (u + 0.002, v + 0.123)], "jeu", [(0, 1, 2), (0, 2, 3)])


def verre(h=0.13, r=0.034, liquide=(1.0, 0.55, 0.18), couche=False):
    """Verre à pied : le jeu n'a pas de transparence ici, l'ivoire poli et l'ambre en tiennent lieu."""
    p = [(0.030, 0), (0.030, 0.003), (0.005, 0.008), (0.004, h * 0.45), (r * 0.7, h * 0.56), (r, h * 0.78), (r * 0.9, h)]
    k.tour(p, 8, "ivoire", teinte=(0.42, 0.45, 0.5))
    if not couche:
        k.tour([(r * 0.88, h * 0.80), (0, h * 0.80)], 8, "ivoire", teinte=liquide)


# --- Bacs à plantes -----------------------------------------------------------------------------------------
def bac(x0, y0, x1, y1, g):
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        a, h = l / 2, 1.0
        for s, (u, v) in zip((0, 180, 90, -90), ((a, e), (a, e), (e, a), (e, a))):
            with k.pose(rot=s):
                k.baguette(-u - 0.02, u + 0.02, 0, 0.12, 0.02, y=-v, feuille="portor", dessus="portor", bouts=False)
                soubassement(-u, u, 0.12, 0.84, v, 1.2)
                k.baguette(-u, u, 0.84, 0.92, 0.012, y=-v, bande="cannelures", bouts=False)
                k.baguette(-u - 0.03, u + 0.03, 0.92, h, 0.03, y=-v, feuille="ivoire", dessus="ivoire", bouts=False)
                k.face((-u - 0.03, -v - 0.03, h), X, Y, 2 * u + 0.06, 0.09, "ivoire", (0.4, 0.2))
        k.face((-a + 0.05, -e + 0.05, 0.965), X, Y, l - 0.1, 2 * e - 0.1, "tapis", teinte=(0.30, 0.24, 0.2))
        n = max(2, round(l / 0.55))
        for i in range(n):
            plante(-a + (i + 0.5) * l / n, 0.03 * (-1) ** i, 0.96, g * 5 + i)


def plante(x, y, z, g):
    """Kentia, sansevière ou aspidistra : des feuilles courbées, deux tons."""
    r = np.random.default_rng(300 + g)
    genre = g % 3
    n = (13, 14, 15)[genre]
    for i in range(n):
        a = i * 2.39996 + r.uniform(-0.2, 0.2)
        l = r.uniform(*((0.40, 0.66), (0.32, 0.58), (0.30, 0.46))[genre])
        w = r.uniform(*((0.030, 0.042), (0.026, 0.034), (0.050, 0.068))[genre])
        t0, t1 = ((0.25 + 0.45 * i / n, 1.7), (0.04 + 0.22 * i / n, 0.25), (0.35 + 0.5 * i / n, 1.5))[genre]
        vert = np.array([(0.10, 0.17, 0.085), (0.13, 0.19, 0.08), (0.085, 0.15, 0.09)][genre]) * r.uniform(0.8, 1.35)
        with k.avec(detail=i % 2 == 1):
            s = np.linspace(0, 1, 5)
            ang = t0 + (t1 - t0) * s ** 1.6 * 0.8
            seg = l / 4
            pr = np.concatenate([[0], np.cumsum(np.sin(ang[1:]) * seg)])
            pz = np.concatenate([[0], np.cumsum(np.cos(ang[1:]) * seg)])
            lw = w * np.sin(np.clip(0.18 + s * 0.82, 0, 1) * math.pi) ** 0.7
            lw[-1] = 0.002
            c = np.stack([x + pr * math.cos(a), y + pr * math.sin(a), z + pz], 1)
            q = np.array([-math.sin(a), math.cos(a), 0])
            creux = np.stack([-np.cos(ang) * math.cos(a), -np.cos(ang) * math.sin(a), np.sin(ang)], 1) * 0.35
            P = np.stack([c - q * lw[:, None] + creux * lw[:, None], c, c + q * lw[:, None] + creux * lw[:, None]], 1)
            uv = np.stack([np.stack([0.3 + s * 0.3, np.full(5, v)], 1) for v in (0.30, 0.33, 0.36)], 1)
            k.nappe(P, uv, "ivoire", double=True, teinte=vert)


# --- Colonnes -----------------------------------------------------------------------------------------------
def colonne(x, y):
    with k.pose(x, y):
        k.pave(-0.35, -0.35, 0, 0.35, 0.35, 0.16, "portor", sans="z-")
        k.pave(-0.33, -0.33, 0.16, 0.33, 0.33, 0.20, "moulures", bande="poli", sans="z-")
        k.tour([(0.325, 0.20), (0.335, 0.235), (0.325, 0.27), (0.290, 0.29), (0.285, 0.31), (0.305, 0.33), (0.305, 0.35), (0.272, 0.375)], 24, "portor")
        k.tour([(0.270, 0.375), (0.268, 1.02)], 24, "ivoire", cannelures=16, creuse=0.020)
        k.tour([(0.262, 1.02), (0.282, 1.02), (0.282, 1.12), (0.262, 1.12)], 24, bande="chevron")
        k.tour([(0.266, 1.12), (0.263, SOIE)], 24, "ivoire", cannelures=16, creuse=0.020)
        with k.avec(haut=True):
            k.tour([(0.263, SOIE), (0.261, 2.45), (0.259, 2.70), (0.255, 3.02)], 24, "ivoire", cannelures=16, creuse=0.020)
            k.tour([(0.255, 3.02), (0.285, 3.02), (0.285, 3.10), (0.255, 3.10)], 24, bande="perles")
            k.tour([(0.275, 3.10), (0.275, 3.30), (0.262, 3.32)], 24, bande="frise")
            for a, b in zip((3.32, 4.35), (4.35, 5.6)):
                k.tour([(0.252 - (a - 3.3) * 0.006, a), (0.252 - (b - 3.3) * 0.006, b)], 24, "ivoire", cannelures=16, creuse=0.020)
            k.tour([(0.24, 5.6), (0.268, 5.6), (0.268, 5.68), (0.24, 5.68)], 24, bande="perles")
            # Chapiteau : une corbeille de palmes.
            k.tour([(0.24, 5.68), (0.25, 5.95), (0.31, 6.20), (0.40, 6.34)], 24, bande="cannelures", vif=80)
            for i in range(12):
                a = i / 12 * math.tau
                with k.avec(detail=i % 2 == 1):
                    s = np.linspace(0, 1, 5)
                    pr, pz = 0.262 + 0.20 * s ** 2.2, 5.72 + 0.62 * s - 0.10 * s ** 5
                    lw = 0.070 * np.sin(np.clip(0.25 + 0.70 * s, 0, 1) * math.pi) ** 0.6
                    c = np.stack([pr * math.cos(a), pr * math.sin(a), pz], 1)
                    q = np.array([-math.sin(a), math.cos(a), 0])
                    e = np.array([math.cos(a), math.sin(a), 0]) * 0.022
                    P = np.stack([c - q * lw[:, None], c + e, c + q * lw[:, None]], 1)[::-1]
                    k.nappe(P, np.stack([np.stack([s * 0.4, np.full(5, v)], 1) for v in (0.57, 0.58, 0.59)], 1), "moulures", bande="poli")
            k.pave(-0.40, -0.40, 6.34, 0.40, 0.40, 6.42, "moulures", bande="oves", sans="z+")
            k.pave(-0.46, -0.46, 6.42, 0.46, 0.46, 6.62, sans="z+")
            k.pave(-0.35, -0.35, 6.62, 0.35, 0.35, 7.15)


# --- Scène et colonne-horloge -------------------------------------------------------------------------------
def scene():
    x0, y0, x1, y1 = 21, 16, 25, 20
    # Jupe de velours : les ouvertures de la map restent ouvertes.
    for rot, orig, bouts in ((0, (21, 16), ((0, 1.0), (2.2, 4.0))), (180, (25, 20), ((0, 1.2), (2.4, 4.0))), (-90, (21, 20), ((0, 1.4), (2.6, 4.0))), (90, (25, 16), ((0, 1.6), (2.8, 4.0)))):
        with k.pose(*orig, 0, rot):
            for a, b in bouts:
                k.drape(a, b, 0.01, 1.0, y=0.03, pli=0.125, creux=0.045, frange=0.12, seg=6)
                with k.pose((a + b) / 2, 0.09, 0, 180):
                    k.face((-(b - a) / 2, 0, 0.0), X, Z, b - a, 1.02, "velours", (0.03, 0.05), teinte=(0.35, 0.3, 0.3)) if False else k.drape(-(b - a) / 2, (b - a) / 2, 0.01, 1.0, y=0.0, pli=0.25, creux=0.025, frange=0, seg=4, teinte=(0.5, 0.45, 0.45))
            k.baguette(-0.03, 4.03, 0.99, 1.10, 0.035, bande="chevron")
            k.baguette(-0.05, 4.05, 1.10, 1.125, 0.055, bande="poli")
            # Festons : embrasses de laiton entre les pans.
            with k.avec(detail=True):
                for i in range(9):
                    with k.pose(0.25 + i * 0.4375, -0.055, 1.0):
                        k.tour([(0, -0.05), (0.014, -0.035), (0.022, 0), (0.014, 0.018), (0, 0.022)], 8, bande="poli")
                # Rampe de la scène : coquilles de laiton, l'ampoule derrière.
                for i in range(7):
                    with k.pose(0.44 + i * 0.52, 0.10, 1.12, 180):
                        eventail(0.085, 0.085, 7, 0.03)
                        with k.avec(lueur=0.55):
                            k.pave(-0.028, -0.034, 0.004, 0.028, -0.012, 0.03, "ivoire", sans="z-", teinte=(1.0, 0.72, 0.36))
    k.face((x0, y1, 1.02), X, -Y, 4.0, 4.0, "noyer", pas=1.0, teinte=(0.5, 0.5, 0.5))
    k.face((x0 - 0.04, y0 - 0.04, 1.1262), X, Y, 4.08, 0.20, "portor", pas=0.6)
    k.face((x0 - 0.04, y1 - 0.16, 1.1262), X, Y, 4.08, 0.20, "portor", (0, 1), pas=0.6)
    for x in (x0 - 0.04, x1 - 0.16):
        k.face((x, y0 + 0.16, 1.1262), X, Y, 0.20, 3.68, "portor", (x, 0), pas=0.6)
    k.face((x0 + 0.16, y0 + 0.16, 1.1255), X, Y, 3.68, 3.68, "parquet", pas=0.42)
    # La colonne : une gaine de portor, quatre pilastres, l'horloge, puis des palmes qui s'ouvrent sous la verrière.
    with k.pose(23, 18):
        # On rampe sous la scène : le pied de la colonne et le dessous du plancher s'y voient.
        k.pave(-0.60, -0.60, 0, 0.60, 0.60, 1.02, "portor", sans="z- z+")
        k.pave(-0.60, -0.60, 1.12, 0.60, 0.60, 1.30, "portor", sans="z-")
        k.pave(-0.56, -0.56, 1.30, 0.56, 0.56, 1.36, "moulures", bande="poli", sans="z-")
        for s in range(4):
            with k.pose(rot=90 * s):
                k.face((-0.58, -0.58, 1.36), X, Z, 1.16, 1.30, "portor", (s * 0.7, 0.4), pas=0.45)
                for u in (-0.58, 0.48):
                    k.baguette(u, u + 0.10, 1.36, 2.66, 0.02, y=-0.58, bande="cannelures", bouts=True, pas=0.6)
                with k.pose(0, -0.585, 1.62):
                    eventail(0.27, 0.42, 9, 0.035)
                with k.avec(haut=True):
                    k.baguette(-0.66, 0.66, 2.66, 2.76, 0.10, y=-0.56, bande="oves")
                    k.face((-0.62, -0.62, 2.76), X, Z, 1.24, 0.88, "noyer", (s * 0.3, 0.2), pas=0.42)
                    for u in (-0.62, 0.52):
                        k.baguette(u, u + 0.10, 2.78, 3.62, 0.02, y=-0.62, bande="poli")
                    k.baguette(-0.74, 0.74, 3.64, 3.74, 0.05, y=-0.66, bande="oves")
                    k.baguette(-0.70, 0.70, 3.74, 3.86, 0.02, y=-0.62)
                    horloge(-0.64, 3.2)
        with k.avec(haut=True):
            k.face((-0.72, -0.72, 3.86), X, Y, 1.44, 1.44, "noyer", pas=0.5)
            k.tour([(0.50, 3.86), (0.50, 3.92), (0.40, 3.98), (0.38, 4.02)], 24, bande="poli")
            k.tour([(0.37, 4.02), (0.36, 4.7), (0.355, 5.0), (0.35, 5.3)], 24, "ivoire", cannelures=16, creuse=0.03)
            k.tour([(0.34, 5.3), (0.40, 5.3), (0.40, 5.40), (0.34, 5.40)], 24, bande="perles")
            # Seize palmes de laiton et de verre : elles portent la verrière.
            for i in range(16):
                a = (i + 0.5) / 16 * math.tau
                s = np.linspace(0, 1, 9)
                pr, pz = 0.36 + 1.55 * s ** 2.1, 5.36 + 1.10 * np.sin(s * math.pi / 2) ** 0.9
                lw = (pr + 0.02) * math.tan(math.pi / 16) * (0.97 - 0.10 * s ** 6)
                c = np.stack([pr * math.cos(a), pr * math.sin(a), pz], 1)
                q = np.array([-math.sin(a), math.cos(a), 0])
                e = np.array([0, 0, 1.0]) * 0.03
                P = np.stack([c - q * lw[:, None] - e, c - q * lw[:, None] * 0.5, c + e * 0.4, c + q * lw[:, None] * 0.5, c + q * lw[:, None] - e], 1)
                t = i % 2
                k.nappe(P, np.stack([np.stack([np.full(9, 1.3 + v * 0.5), 0.2 + s * 1.3], 1) for v in (0, 0.25, 0.5, 0.75, 1)], 1), "ivoire", teinte=(1.0, 0.80, 0.52) if t else (0.62, 0.16, 0.14))
                k.tube(np.stack([(pr + 0.0) * math.cos(a - math.pi / 16), (pr + 0.0) * math.sin(a - math.pi / 16), pz - 0.035], 1), 0.017, 5)
            k.tour([(1.86, 6.40), (1.95, 6.40), (1.95, 6.50), (1.86, 6.50)], 32, bande="oves")


def horloge(y, z, r=0.33):
    """Cadran dans le plan y, face à -y : ivoire, heures de laiton, aiguilles, lunette."""
    a = np.linspace(0, math.tau, 25)[:-1]
    p = np.concatenate([[(0, y, z)], np.stack([r * np.cos(a), np.full(24, y), z + r * np.sin(a)], 1)])
    k.mail(p, np.broadcast_to((0, -1, 0), (25, 3)), np.stack([p[:, 0] + 1.3, p[:, 2] - 2.6], 1), "ivoire", [(0, i + 1, (i + 1) % 24 + 1) for i in range(24)])
    with k.pose(0, y, z, 0, (90, 0)):
        k.tour([(r - 0.01, 0), (r - 0.01, 0.03), (r + 0.02, 0.045), (r + 0.045, 0.02), (r + 0.045, 0)], 24, bande="perles")
    for i in range(12):
        b = i * math.tau / 12
        l, w = (0.075, 0.014) if i % 3 == 0 else (0.045, 0.008)
        d, t = np.array([math.sin(b), 0, math.cos(b)]), np.array([math.cos(b), 0, -math.sin(b)])
        k.face(np.array([0, y - 0.004, z]) + d * (r - 0.04 - l) - t * w / 2, t, d, w, l, "noyer", teinte=NOIR)
    # Dix heures dix, comme chez l'horloger ; il est passé minuit depuis longtemps.
    for b, l, w in ((-1.05, 0.17, 0.022), (1.05, 0.26, 0.014)):
        d, t = np.array([math.sin(b), 0, math.cos(b)]), np.array([math.cos(b), 0, -math.sin(b)])
        k.face(np.array([0, y - 0.010, z]) - d * 0.04 - t * w / 2, t, d, w, l + 0.04, "noyer", teinte=NOIR)


# --- Escaliers ----------------------------------------------------------------------------------------------
def escalier(orig, rot, l=7.0, w=2.0, h=3.6, n=18):
    """Il monte vers +x ; y va de 0 à w. Marches d'ivoire, contremarches de portor, tapis tenu par des tringles."""
    with k.pose(*orig, 0, rot):
        g, c = l / n, h / n
        for i in range(n):
            x0, z1 = i * g, (i + 1) * c
            zc = z1 - c * 0.25
            z = zc
            k.face((x0, w, i * c), -Y, Z, w, c, "portor", (i * 0.37, 0.3))
            k.face((x0 - 0.02, 0, z), X, Y, g + 0.02, w, "ivoire", (i * 0.21, 0.1), pas=0.7)
            k.face((x0 - 0.02, w, z - 0.03), -Y, Z, w, 0.03, "ivoire", (0, i * 0.1))
            # Le tapis : dessus, nez, contremarche.
            t = 0.42
            for o, du, dv, lu, lv, v in (((x0 - 0.026, w - t, max(0.004, z - c + 0.004)), -Y, Z, w - 2 * t, min(z, c) - 0.002, 0), ((x0 - 0.026, t, z + 0.006), X, Y, g + 0.012, w - 2 * t, c)):
                if du[1]:
                    k.face(o, du, dv, lu, lv, "tapis", (0.17, i * (g + c)), pas=0.6)
                else:
                    p = np.array([o, np.array(o) + (0, lv, 0), np.array(o) + (lu, lv, 0), np.array(o) + (lu, 0, 0)])
                    k.mail(p, np.broadcast_to((0, 0, 1), (4, 3)), [(0.17 + lv, i * (g + c) + c), (0.17, i * (g + c) + c), (0.17, i * (g + c) + c + lu), (0.17 + lv, i * (g + c) + c + lu)], "tapis", [(0, 2, 1), (0, 3, 2)])
            with k.avec(detail=True):
                b = max(0.012, z - c + 0.016)
                k.tube([(x0 - 0.034, t - 0.04, b), (x0 - 0.034, w - t + 0.04, b)], 0.009, 5)
        # Les flancs : un limon de noyer sous les marches, un filet de laiton, des panneaux.
        for y, s in ((0, 1), (w, -1)):
            for i in range(n):
                x0 = i * g
                p = [(x0, y, 0), (x0 + g, y, 0), (x0 + g, y, (i + 0.75) * c), (x0, y, (i + 0.75) * c)]
                nn = (0, -s, 0)
                uv = [(q[0] / 1.166 * 1.2, min(q[2] / 1.1, 1) * 0.9 if False else q[2]) for q in p]
                k.mail(np.array(p) - np.array([0, s * 0.004, 0]), np.broadcast_to(nn, (4, 3)), [(a, b) for a, b in uv], "noyer", [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)])
            # Limon en biais.
            for dz, e, bande in ((-0.30, 0.03, None), (-0.33, 0.04, "poli"), (-0.02 - 0.0, 0.035, "poli")):
                ep = 0.26 if bande is None else 0.03
                a, b = np.array([0.80, y - s * e, 0.80 * h / l + dz + 0.05]), np.array([l, y - s * e, h + dz + 0.05])
                d = b - a
                m = np.linalg.norm(d)
                if s > 0:
                    k.face(a, d / m, np.cross((0, -1, 0), d / m) * -1 if False else np.array([-d[2], 0, d[0]]) / m, m, ep, "noyer", (0, 0.3), 0.8, bande)
                else:
                    k.face(b, -d / m, np.array([-d[2], 0, d[0]]) / m, m, ep, "noyer", (0, 0.3), 0.8, bande)
        # Sous le limon, des panneaux de boiserie, de plus en plus hauts.
        for rot_, ox, oy in ((0, 0, 0), (180, l, w)):
            with k.pose(ox, oy, 0, rot_):
                k.baguette(0.25, l, 0, 0.12, 0.03, feuille="portor", dessus="portor", pas=1.0)
                for i in range(6):
                    a = 1.0 + i * 1.0
                    hh = a * h / l - 0.42
                    x0, x1 = (a, a + 1.0) if rot_ == 0 else (l - a - 1.0, l - a)
                    if hh < 0.25:
                        continue
                    p = np.array([(x0 + 0.03, -0.012, 0.13), (x1 - 0.03, -0.012, 0.13), (x1 - 0.03, -0.012, 0.13 + hh), (x0 + 0.03, -0.012, 0.13 + hh)])
                    if hh < 1.2:
                        k.mail(p, np.broadcast_to((0, -1, 0), (4, 3)), [(0, 0), (1.2, 0), (1.2, 0.9), (0, 0.9)], "boiserie", [(0, 1, 2), (0, 2, 3)])
                    else:
                        p[2:, 2] = 1.02
                        k.mail(p, np.broadcast_to((0, -1, 0), (4, 3)), [(0, 0), (1.2, 0), (1.2, 0.9), (0, 0.9)], "boiserie", [(0, 1, 2), (0, 2, 3)])
                        k.baguette(x0, x1, 1.02, 1.08, 0.03, bande="perles", bouts=False)
                        panneau_velours(x0 + 0.05, x1 - 0.05, 1.12, 0.13 + hh, 0.012)
        # Pilastre de départ : il tient dans la première marche.
        for y in (0.09, w - 0.09):
            with k.pose(0.09, y):
                k.pave(-0.075, -0.075, 0, 0.075, 0.075, 0.16, "portor", sans="z-")


# --- Plafond ------------------------------------------------------------------------------------------------
def plafond():
    lx, ly, z = 5.6, 5.06, 7.18
    for i in range(8):
        for j in range(6):
            vide = 2 <= i <= 5 and 2 <= j <= 4
            x0, y0 = 0.6 + i * lx, 0.6 + j * ly
            if vide:
                continue
            with k.avec(haut=1 <= i <= 6 and 1 <= j <= 5):
                for a in range(2):
                    for b in range(2):
                        w, d = (lx - 0.30) / 2, (ly - 0.30) / 2
                        o = np.array([x0 + 0.15 + a * w, y0 + 0.15 + (b + 1) * d, z - 0.16])
                        # Quatre mailles là où la lumière des lustres se pose ; deux ailleurs, où rien n'est cuit que les creux.
                        n = 4 if 1 <= i <= 6 and 1 <= j <= 5 else 2
                        s, t = np.meshgrid(np.linspace(0, 1, n + 1), np.linspace(0, 1, n + 1))
                        p = o + s.ravel()[:, None] * np.array([w, 0, 0]) + t.ravel()[:, None] * np.array([0, -d, 0])
                        q = (np.arange(n)[:, None] * (n + 1) + np.arange(n)[None]).ravel()
                        k.mail(p, np.broadcast_to((0, 0, -1), p.shape), np.stack([s.ravel() * 2.4, t.ravel() * 2.4], 1), "caisson", np.concatenate([np.stack([q, q + 1, q + n + 2], 1), np.stack([q, q + n + 2, q + n + 1], 1)]))
    # Poutres de noyer sur chaque ligne ; une bande de chevrons dessous.
    def poutre(o, u, l):
        u, v = np.array(u, float), np.cross(Z, u)
        o = np.array(o, float)
        k.face(o - v * 0.13 + Z * 6.72, u, -v * -1 if False else np.array(v) * 1.0, l, 0.26, "noyer", (0.2, o[0] * 0.3), 1.1) if False else None
        a = o + v * 0.13 + Z * 6.74
        k.face(a, u, -v, l, 0.26, "noyer", (o[1] * 0.3, 0.3), 1.45)
        k.face(o + v * 0.05 + Z * 6.735, u, -v, l, 0.10, "moulures", (0, 0), 1.45, "chevron")
        k.face(o - v * 0.13 + Z * 6.74, u, Z, l, 0.30, "noyer", (0.1, 0.5), 1.45)
        k.face(o + v * 0.13 + u * l + Z * 6.74, -u, Z, l, 0.30, "noyer", (0.6, 0.2), 1.45)
        for s in (-1, 1):
            q = o + v * 0.155 * s + Z * 6.98
            k.face(q if s < 0 else q + u * l, u * -s, Z, l, 0.07, "moulures", (0, 0), 1.45, "oves")
    for i in range(1, 8):
        for j in range(6):
            if 3 <= i <= 5 and 2 <= j <= 4:
                continue
            with k.avec(haut=2 <= i <= 6 and 1 <= j <= 5):
                poutre((0.6 + i * lx, 0.6 + j * ly, 0), Y, ly)
    for j in range(1, 6):
        for i in range(8):
            if 3 <= j <= 4 and 2 <= i <= 5:
                continue
            with k.avec(haut=1 <= i <= 6 and 2 <= j <= 5):
                poutre((0.6 + i * lx, 0.6 + j * ly, 0), X, lx)
    # La verrière : une voûte peu profonde de vitraux, éventails tournés vers le milieu, serrée de laiton.
    with k.avec(haut=True):
        a0, a1, b0, b1 = 0.6 + 2 * lx, 0.6 + 6 * lx, 0.6 + 2 * ly, 0.6 + 5 * ly
        nx, ny = 6, 4
        w, d = (a1 - a0) / nx, (b1 - b0) / ny
        haut = lambda x, y: 6.86 + 0.30 * (1 - abs((x - (a0 + a1) / 2) / ((a1 - a0) / 2)) ** 2.4) * (1 - abs((y - (b0 + b1) / 2) / ((b1 - b0) / 2)) ** 2.4)
        m = 4
        for i in range(nx):
            for j in range(ny):
                s, t = np.meshgrid(np.linspace(0, 1, m + 1), np.linspace(0, 1, m + 1))
                px, py = a0 + (i + s) * w, b0 + (j + t) * d
                P = np.stack([px, py, np.vectorize(haut)(px, py)], 2)
                # L'éventail s'ouvre vers le milieu.
                v = t if j >= ny / 2 else 1 - t
                uv = np.stack([s * 3.4, (1 - v) * 3.4], 2)
                with k.avec(lueur=0.30):
                    k.nappe(P[::-1], uv[::-1], "vitrail")
        for i in range(nx + 1):
            q = np.linspace(b0, b1, ny * m + 1)
            x = a0 + i * w
            k.tube([(x, y, haut(x, y) - 0.03) for y in q], 0.045 if i % 3 else 0.065, 4)
        for j in range(ny + 1):
            q = np.linspace(a0, a1, nx * m + 1)
            y = b0 + j * d
            k.tube([(x, y, haut(x, y) - 0.03) for x in q], 0.045 if j % 2 else 0.065, 4)
        # Le cadre : corniche dorée à trois ressauts, tout autour du vide.
        for rot, orig, l in ((0, (a0, b1), a1 - a0), (180, (a1, b0), a1 - a0), (90, (a0, b0), b1 - b0), (-90, (a1, b1), b1 - b0)):
            with k.pose(*orig, 0, rot):
                k.baguette(0, l, 6.44, 6.52, 0.30, y=0.13, bande="perles", pas=0.7, bouts=False)
                k.baguette(0, l, 6.52, 6.72, 0.36, y=0.13, bande="frise", pas=0.5, bouts=False)
                k.baguette(0, l, 6.72, 6.80, 0.42, y=0.13, bande="oves", pas=0.7, bouts=False)
                k.baguette(0, l, 6.80, 6.90, 0.46, y=0.13, pas=0.7, bouts=False)


# --- Lustres ------------------------------------------------------------------------------------------------
LUSTRES = [(23, 14.4, 4.6, 1.5), (23, 21.6, 4.6, 1.5), (17.2, 14.2, 4.4, 1.0), (29.2, 20.8, 4.4, 1.0), (17.2, 21, 4.4, 1.0), (29.2, 14.8, 4.4, 1.0)]


def goutte(p, r, h, teinte=(1.0, 0.93, 0.80)):
    """Pendeloque taillée : deux pointes, quatre pans."""
    x, y, z = p
    c = [(x + r, y, z), (x, y + r, z), (x - r, y, z), (x, y - r, z)]
    for i in range(4):
        for q in ((c[i], c[(i + 1) % 4], (x, y, z + h * 0.35)), (c[(i + 1) % 4], c[i], (x, y, z - h * 0.65))):
            q = np.array(q)
            n = np.cross(q[1] - q[0], q[2] - q[0])
            k.mail(q, np.broadcast_to(n / np.linalg.norm(n), (3, 3)), [(0.2, 0.2), (0.22, 0.2), (0.21, 0.23)], "ivoire", [(0, 1, 2)], teinte)


def cable(x, y, z, e):
    """Ce qui reste au plafond quand un lustre tombe : sa rosace et son câble."""
    with k.pose(x, y, z), k.avec(haut=True):
        haut = 6.95 - z
        k.tube([(0, 0, 1.26 * e), (0, 0, haut)], 0.014, 5)
        k.tour([(0.02, haut - 0.10), (0.12 * e, haut - 0.05), (0.15 * e, haut)], 12, bande="poli")


def lustre(e=1.0):
    """Trois couronnes, des bougies, des guirlandes de cristal. Une pièce à part, posée six fois par le jeu : la première peut tomber. Origine : sa pointe."""
    with k.avec(haut=True):
        H = 1.40 * e
        k.tour([(0, 0.02 * e), (0.03 * e, 0.05 * e), (0.075 * e, 0.12 * e), (0.10 * e, 0.17 * e), (0.05 * e, 0.24 * e), (0.032 * e, 0.34 * e), (0.032 * e, 0.62 * e), (0.075 * e, 0.68 * e), (0.032 * e, 0.75 * e), (0.028 * e, H * 0.80), (0.06 * e, H * 0.85), (0.02 * e, H * 0.92)], 10, bande="poli", vif=75)
        for R, zz, n in ((0.80 * e, 0.34 * e, 12), (0.46 * e, 0.74 * e, 6)):
            k.tour([(R - 0.02, zz - 0.022 * e), (R + 0.012, zz - 0.022 * e), (R + 0.012, zz + 0.022 * e), (R - 0.02, zz + 0.022 * e), (R - 0.02, zz - 0.022 * e)], 24, bande="perles", vif=20)
            for i in range(n):
                a = (i + 0.5) / n * math.tau
                c, s = math.cos(a), math.sin(a)
                if i % 2 == 0 or n == 6:
                    u = np.linspace(0, 1, 6)
                    rr = 0.04 * e + (R - 0.04 * e) * u
                    k.tube(np.stack([rr * c, rr * s, zz - 0.10 * e * np.sin(u * math.pi) + 0.05 * e * (1 - u)], 1), 0.010 * e, 4)
                with k.pose(R * c, R * s, zz):
                    k.tour([(0.012 * e, 0.0), (0.042 * e, 0.040 * e), (0.014 * e, 0.048 * e)], 6, bande="poli")
                    k.tour([(0.013 * e, 0.045 * e), (0.013 * e, 0.125 * e)], 5, "ivoire", teinte=(1, 0.95, 0.85))
                    with k.avec(lueur=1.0):
                        k.tour([(0.006 * e, 0.125 * e), (0.021 * e, 0.158 * e), (0, 0.225 * e)], 5, "ivoire", vif=90, teinte=(1.0, 0.76, 0.42))
        # Guirlandes, de la petite couronne à la grande, puis sous la grande jusqu'à la pointe.
        with k.avec(lueur=0.16):
            for (r0, z0), (r1, z1), n, m, creux in (((0.46 * e, 0.70 * e), (0.80 * e, 0.34 * e), 12, 6, 0.12), ((0.80 * e, 0.31 * e), (0.09 * e, 0.12 * e), 12, 8, 0.13), ((0.07 * e, 1.12 * e), (0.46 * e, 0.76 * e), 12, 5, 0.07)):
                for i in range(n):
                    a = i / n * math.tau
                    with k.avec(detail=i % 2 == 1):
                        for j in range(m):
                            u = (j + 0.5) / m
                            r = r0 + (r1 - r0) * u
                            goutte((r * math.cos(a), r * math.sin(a), z0 + (z1 - z0) * u - creux * e * math.sin(u * math.pi)), 0.014 * e, 0.052 * e)
            for i in range(24):
                a = i / 24 * math.tau
                with k.avec(detail=i % 2 == 1):
                    goutte((0.80 * e * math.cos(a), 0.80 * e * math.sin(a), 0.255 * e), 0.017 * e, 0.095 * e)
            goutte((0, 0, 0.0), 0.05 * e, 0.17 * e)


# --- Appliques ----------------------------------------------------------------------------------------------
APPLIQUES = [(G, 15.8, 90), (G, 20.0, 90), (D, 16.0, -90), (D, 21.45, -90), (16.4, N_, 0), (25.4, N_, 0), (18.9, S_, 180), (32.9, S_, 180)]


def applique(x, y, rot, z=2.12):
    """Coquille d'albâtre sur une platine de laiton."""
    with k.pose(x, y, z, rot):
        k.baguette(-0.045, 0.045, -0.20, 0.02, 0.03, y=-0.012, bande="mat")
        a = np.linspace(0, math.pi, 9)
        s = np.linspace(0, 1, 5)
        with k.avec(lueur=0.55):
            P = np.stack([np.stack([-np.cos(a) * (0.05 + 0.10 * u), -0.02 - np.sin(a) * (0.05 + 0.11 * u) * (1 + 0.06 * np.cos(a * 16)), np.full(9, -0.05 + 0.22 * u ** 1.3)], 1) for u in s])
            k.nappe(P, np.stack([np.stack([a * 0.1, np.full(9, 0.2 + 0.2 * u)], 1) for u in s]), "ivoire", double=True, teinte=(1.0, 0.70, 0.38))
        with k.pose(0, -0.055, -0.075):
            k.tour([(0, -0.05), (0.02, -0.03), (0.035, 0.0), (0.055, 0.03), (0.06, 0.04)], 10, bande="poli")


# --- Tables -------------------------------------------------------------------------------------------------
def table(x, y, g):
    """Table de cartes : pieds tournés, ceinture de noyer, bourrelet de cuir, drap imprimé. 2 × 1,1 m, 85 cm."""
    with k.pose(x, y, 0, 180 * (g % 2)):
        a, b, h = 1.0, 0.55, 0.85
        for s in (-0.62, 0.62):
            with k.pose(s, 0):
                k.pave(-0.07, -0.40, 0.0, 0.07, 0.40, 0.07, sans="z-")
                for q in (-0.36, 0.36):
                    with k.pose(0, q, 0.07):
                        k.tour([(0.05, 0), (0.055, 0.015), (0.03, 0.03), (0, 0.035)], 8, bande="poli")
                k.tour([(0.11, 0.07), (0.12, 0.10), (0.06, 0.14), (0.055, 0.17), (0.085, 0.26), (0.095, 0.36), (0.075, 0.48), (0.05, 0.54), (0.05, 0.57), (0.09, 0.60), (0.12, 0.66)], 14, vif=60)
                k.tour([(0.050, 0.545), (0.064, 0.545), (0.064, 0.565), (0.050, 0.565)], 14, bande="poli")
        k.pave(-0.62, -0.03, 0.16, 0.62, 0.03, 0.24)
        k.pave(-a + 0.10, -b + 0.10, 0.66, a - 0.10, b - 0.10, 0.70, sans="z+")
        for s, (u, v) in zip((0, 180, 90, -90), ((a, b), (a, b), (b, a), (b, a))):
            with k.pose(rot=s):
                k.baguette(-u + 0.06, u - 0.06, 0.69, 0.79, 0.02, y=-v + 0.07, pas=0.7)
                k.baguette(-u + 0.06, u - 0.06, 0.715, 0.735, 0.026, y=-v + 0.07, bande="poli", bouts=False)
        # Bourrelet : un rectangle arrondi balayé.
        m = 40
        t = np.linspace(0, math.tau, m + 1)
        co, si = np.cos(t), np.sin(t)
        r = 0.16
        cx, cy = np.sign(np.round(co, 6)) * (a - r - 0.06), np.sign(np.round(si, 6)) * (b - r - 0.06)
        coin = np.stack([cx + r * co, cy + r * si], 1)
        ph = np.linspace(-0.3, math.pi + 0.5, 7)
        P = np.stack([np.stack([coin[:, 0] + 0.055 * np.cos(f) * co, coin[:, 1] + 0.055 * np.cos(f) * si, np.full(m + 1, 0.812 + 0.040 * math.sin(f))], 1) for f in ph])
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(coin, axis=0), axis=1))])
        k.nappe(P, np.stack([np.stack([(s * 0.9 / s[-1] * 1 + 0.04), np.full(m + 1, 1.2 + f * 0.05)], 1) for f in ph]), "jeu", teinte=(1.15, 1.0, 0.95))
        k.mail(np.concatenate([[(0, 0, 0.822)], np.concatenate([coin[:-1], np.full((m, 1), 0.822)], 1)]), np.broadcast_to((0, 0, 1), (m + 1, 3)), np.concatenate([[(1.0, 0.5)], np.stack([1.0 + coin[:-1, 0], 0.5 + coin[:-1, 1] * 0.95], 1)]), "jeu", [(0, i + 1, (i + 1) % m + 1) for i in range(m)])
        # Une partie laissée en plan.
        z = 0.8235
        r_ = np.random.default_rng(40 + g)
        with k.avec(detail=True):
            # Râtelier du croupier et sabot.
            k.pave(-0.34, 0.27, z, 0.34, 0.39, z + 0.018, "moulures", bande="mat", sans="z-")
            for i in range(9):
                with k.pose(-0.29 + i * 0.0725, 0.33, z + 0.018):
                    pile_jetons(int(r_.integers(5, 15)), i % 6)
            with k.pose(-0.60, 0.22, z, 24):
                k.pave(-0.055, -0.13, 0, 0.055, 0.13, 0.09, sans="z-")
                k.pave(-0.058, -0.133, 0.09, 0.058, 0.06, 0.10, "moulures", bande="poli", sans="z-")
                carte(0, -0.165, 0.012, 0, 0, dos=True)
            for p in range(5):
                t_ = (p - 2) * 0.27
                bx, by = 1.16 * math.sin(t_), 1.12 - 1.42 * math.cos(t_)
                if p == g % 5:
                    continue
                for q in range(int(r_.integers(2, 4))):
                    carte(bx * 1.0 + q * 0.030, by + 0.02 + q * 0.012, z + 0.001 * (q + 1), math.degrees(t_) + r_.uniform(-14, 14), int(r_.integers(0, 6)))
                with k.pose(bx + 0.09, by - 0.06, z):
                    pile_jetons(int(r_.integers(2, 9)), int(r_.integers(0, 6)))
                    with k.pose(0.045, 0.012):
                        pile_jetons(int(r_.integers(1, 6)), int(r_.integers(0, 6)))
        # Un détail par table : verre renversé, seau à champagne, cigare qui s'éteint, masque de gala.
        if g == 0:
            with k.pose(0.70, -0.12, z + 0.034, 35, (0, 90)):
                verre(couche=True)
            k.tour([(0.10, 0), (0, 0.0012)], 14, "ivoire", teinte=(0.18, 0.05, 0.05)) if False else None
            with k.pose(0.56, -0.05, z + 0.0008):
                k.tour([(0.11, 0), (0, 0.0006)], 14, "portor", teinte=(0.9, 0.35, 0.3))
        elif g == 1:
            with k.pose(0.72, 0.10, z):
                k.tour([(0.055, 0), (0.06, 0.01), (0.085, 0.16), (0.095, 0.165), (0.095, 0.175), (0.085, 0.175), (0.075, 0.12), (0, 0.12)], 14, bande="poli")
                with k.pose(0.02, 0, 0.10, 0, (0, 16)):
                    flacon(0.26, (0.28, 0.30, 0.16))
        elif g == 2:
            with k.pose(0.66, 0.02, z):
                k.tour([(0.06, 0), (0.075, 0.022), (0.068, 0.026), (0.055, 0.010), (0, 0.008)], 12, bande="poli")
                k.tube([(-0.01, 0, 0.012), (0.10, 0.02, 0.034)], 0.0085, 6, "noyer", None, (0.7, 0.55, 0.45))
                with k.avec(lueur=0.5):
                    k.tube([(-0.018, -0.0015, 0.010), (-0.010, 0, 0.012)], 0.0078, 6, "ivoire", None, (1.0, 0.30, 0.08))
        else:
            # Loup de velours noir, ruban défait.
            u, v = np.meshgrid(np.linspace(-1, 1, 11), np.linspace(-1, 1, 5))
            trou = np.exp(-(((np.abs(u) - 0.48) / 0.22) ** 2 + (v / 0.42) ** 2))
            P = np.stack([0.62 + u * 0.085, -0.02 + v * 0.032 * (1 + 0.4 * np.abs(u)) + 0.012 * np.abs(u), z + 0.028 * (1 - u ** 2) + 0.004 - 0.02 * trou], 2)
            k.nappe(P, np.stack([0.1 + u * 0.05, 0.1 + v * 0.02], 2), "ivoire", teinte=(0.05, 0.045, 0.055))
            k.tube([(0.70, 0.0, z + 0.004), (0.78, 0.05, z + 0.004), (0.84, -0.03, z + 0.003), (0.92, 0.02, z + 0.003)], 0.004, 4, "velours", None)
        with k.pose(-0.78, -0.10, z):
            verre()


# --- Ce qui traîne ------------------------------------------------------------------------------------------
def traine():
    """Posé au sol ou sur les meubles, plat ou tout petit : personne ne s'y cache, personne ne bute dessus."""
    r = np.random.default_rng(77)
    with k.avec(detail=True):
        for cx, cy, n in ((15.4, 15.9, 9), (29.9, 23.1, 7), (24.6, 10.9, 5), (20.2, 24.4, 5), (17.9, 19.6, 6)):
            for i in range(n):
                a, d = r.uniform(0, math.tau), r.uniform(0.05, 0.6)
                carte(cx + d * math.cos(a), cy + d * math.sin(a), 0.009 + 0.0012 * i, r.uniform(0, 360), int(r.integers(0, 6)), dos=r.random() < 0.35)
            for i in range(n // 2):
                a, d = r.uniform(0, math.tau), r.uniform(0.1, 0.8)
                with k.pose(cx + d * math.cos(a), cy + d * math.sin(a), 0.007):
                    pile_jetons(1, int(r.integers(0, 6)))
        # Un gant blanc et un programme sur un bac, un haut-de-forme oublié sur le meuble de change.
        with k.pose(14.1, 16.6, 1.775, 20):
            k.tour([(0.155, 0), (0.158, 0.008), (0.10, 0.010), (0.098, 0.02), (0.090, 0.15), (0.10, 0.165), (0, 0.168)], 16, "velours", teinte=(0.10, 0.10, 0.13), vif=60)
            k.tour([(0.1005, 0.012), (0.0985, 0.045)], 16, "velours", teinte=(0.9, 0.7, 0.7))
        for x, y, z, t in ((31.9, 18.4, 1.775, (1, 0.93, 0.78)), (31.8, 18.35, 1.782, (0.9, 0.55, 0.5))):
            with k.pose(x, y, z, 17 if z < 1.78 else 40):
                k.pave(-0.10, -0.14, 0, 0.10, 0.14, 0.006, "ivoire", teinte=t, sans="z-")
        with k.pose(26.4, 26.35, 1.775):
            k.tour([(0.13, 0), (0.15, 0.006), (0.16, 0.014), (0.155, 0.016), (0, 0.008)], 18, bande="poli")
            for q in ((-0.05, 0.03), (0.05, 0.05), (0.0, -0.07)):
                with k.pose(*q, 0.01):
                    verre(liquide=(1.1, 0.75, 0.3))


# --- Tentures des balustrades -------------------------------------------------------------------------------
TENTURES = [(11.96, 9, 12.04, 14), (11.96, 17, 12.04, 22), (33.96, 13, 34.04, 18), (33.96, 21, 34.04, 26), (15, 7.96, 20, 8.04), (26, 7.96, 31, 8.04), (15, 27.96, 20, 28.04), (26, 27.96, 31, 28.04)]


def tenture(x0, y0, x1, y1):
    alongx = x1 - x0 > y1 - y0
    l = x1 - x0 if alongx else y1 - y0
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        for s in (0, 180):
            with k.pose(rot=s):
                k.drape(-l / 2, l / 2, 3.61, 4.58, y=-0.030, pli=0.20, creux=0.045, frange=0.12, seg=4)
        k.tube([(-l / 2 - 0.08, 0, 4.60), (l / 2 + 0.08, 0, 4.60)], 0.030, 8)


# --- Garde-corps ----------------------------------------------------------------------------------------------
def en_ligne(s):
    """Une balustrade par ses deux bouts : le volume a huit centimètres d'épaisseur."""
    e = 0.04
    return (s["x0"] + e, s["y0"] + e, s["x1"] - e, s["y1"] - e)


RAILS = [(12.0, 8.0, 12.0, 25.5), (34.0, 10.5, 34.0, 28.0), (12.0, 8.0, 34.0, 8.0), (12.0, 28.0, 34.0, 28.0), (12.0, 27.7, 12.0, 28.0)]


def rail(x0, y0, x1, y1):
    """Balustrade de la mezzanine : fuseaux de laiton entre des poteaux de noyer, on voit et on tire au travers, comme le disent les règles."""
    l = math.hypot(x1 - x0, y1 - y0)
    with k.pose(x0, y0, 3.6, 0 if x1 > x0 else 90):
        k.pave(0, -0.05, 0.015, l, 0.05, 0.075, "portor", sans="z- x- x+", pas=3.0)
        k.pave(0, -0.014, 0.12, l, 0.014, 0.145, "moulures", bande="poli", sans="x- x+", pas=3.0)
        k.pave(0, -0.014, 0.775, l, 0.014, 0.80, "moulures", bande="poli", sans="x- x+", pas=3.0)
        for s in (0, 180):
            with k.pose(l / 2, 0, 0, s):
                k.baguette(-l / 2, l / 2, 0.83, 0.90, 0.055, bouts=False, pas=3.0)
        n = max(1, round(l / 1.45))
        w = l / n
        for i in range(n + 1):
            x = min(max(i * w, 0.035), l - 0.035)
            k.pave(x - 0.032, -0.032, 0.075, x + 0.032, 0.032, 0.83, sans="z- z+")
        for i in range(n):
            m = round(w / 0.29)
            for j in range(1, m):
                x = i * w + j * w / m
                k.pave(x - 0.009, -0.009, 0.145, x + 0.009, 0.009, 0.775, "moulures", bande="poli", sans="z- z+")
                if j % 2:
                    with k.avec(detail=True), k.pose(x, 0, 0.46):
                        k.tour([(0.009, -0.05), (0.024, 0), (0.009, 0.05)], 5, bande="poli")


# --- Assemblage ---------------------------------------------------------------------------------------------
def poids():
    """Triangles par sorte de pièce : cran bas, tout. Pour savoir où ils partent."""
    out = {}
    for nom, a, b in PESE:
        t = np.concatenate(k.fin[a:b]) if b > a else np.zeros(0, bool)
        q = out.setdefault(nom, [0, 0])
        q[0] += int((~t).sum())
        q[1] += len(t)
    return out


PESE = []


def pese(f):
    def g(*a, **q):
        d = len(k.fin)
        f(*a, **q)
        PESE.append((f.__name__, d, len(k.fin)))
    return g


sol, mur, balcon, paravent, ilot, bac, colonne, scene, escalier, plafond, cable, applique, table, traine, rail = (pese(f) for f in (sol, mur, balcon, paravent, ilot, bac, colonne, scene, escalier, plafond, cable, applique, table, traine, rail))


def construit():
    sol()
    for m in murs_salle():
        mur(*m)
    balcon()
    sol_balcon()
    for p in PLAN.meubles("paravent", PARAVENTS, SALLE, 0):
        paravent(*p)
    for p in PLAN.meubles("paravent", zone=SALLE, z0=1.12):
        paravent(*p, bas=1.12)
    for i in PLAN.meubles("ilot", ILOTS, SALLE, 0):
        ilot(*i)
    for g, b in enumerate(PLAN.meubles("bac", BACS, SALLE, 0)):
        bac(*b, g if g < len(BACS) else 40 + g)
    for c in PLAN.meubles("colonne", [*COLONNES, MILIEU], SALLE, 0, lambda s: ((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2)):
        # Celle du milieu porte la scène et l'horloge : `scene` la dessine.
        if c != MILIEU:
            colonne(*c)
    scene()
    escalier((19, 27.6), 180)
    escalier((27, 8.4), 0)
    plafond()
    for l in LUSTRES:
        cable(*l)
    for a in APPLIQUES:
        applique(*a)
    for g, (x, y) in enumerate(PLAN.meubles("tapis", TABLES, SALLE, 0, lambda s: ((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2))):
        table(x, y, g)
    traine()
    for t in PLAN.meubles("tenture", TENTURES, z0=3.6):
        tenture(*t)
    for r in PLAN.meubles("rail", RAILS, z0=3.6, cle=en_ligne):
        rail(*r)
    return k.reuni()


class Coffrage(Maconnerie):
    """Les gaines d'aération, cachées dans un coffrage : panneaux de boiserie étirés pour tomber juste, plinthe de portor, cimaise au bord du dessus."""

    def pan(self, axe, sens, h, u0, u1, v0, v1, n):
        if n != "panneau":
            return super().pan(axe, sens, h, u0, u1, v0, v1, n)
        l = u1 - u0
        orig = (u0 if sens < 0 else u1, h) if axe == 1 else (h, u0 if sens > 0 else u1)
        with self.k.pose(*orig, 0, (0 if sens < 0 else 180) if axe == 1 else (90 if sens > 0 else -90)):
            if v0 > 0.5 or v1 - v0 < 0.5:
                # Le haut de la colonne, ou ce qui reste au-dessus d'une bouche.
                self.k.face((0, 0, v0), X, Z, l, v1 - v0, "damas" if v1 - v0 > 1 else "noyer", (u0, v0), 0.8, teinte=None if v1 - v0 > 1 else (0.8, 0.75, 0.7))
                return
            self.k.face((0, 0, 0), X, Z, l, 0.12, "portor", (u0, 0), 2.0)
            if l > 0.35:
                soubassement(0, l, 0.12, v1 - 0.05, 0.0, 1.2)
            else:
                self.k.face((0, 0, 0.12), X, Z, l, v1 - 0.17, "noyer", (u0, 0.3), couche=True)
            self.k.baguette(0, l, v1 - 0.06, v1 + 0.005, 0.028)


def gaines():
    S = [*PLAN.ici("gaine"), *PLAN.ici(*CLOISONS, "dalle")]
    looks = ("gaine", *CLOISONS, "dalle")

    def sorte(look, axe, sens, x, y, z):
        if look != "gaine":
            return ""
        c = [x, y, z]
        c[axe] += 0.05 * sens
        dessous = c[2] < 1.02 and any(s["x0"] < c[0] < s["x1"] and s["y0"] < c[1] < s["y1"] and s["z0"] > 0.9 for s in PLAN.ici("gaine"))
        return "dedans" if dessous else "dessus" if axe == 2 else "panneau"
    Coffrage(k, S, looks, sorte, {"dedans": ("noyer", (0.34, 0.31, 0.29), 1.2), "dessus": ("noyer", (0.9, 0.85, 0.8), 1.2), "panneau": ("boiserie", None, 0)}, bornes=(0, 0, 46, 40, 3.5), linteau=lambda s: s["look"] != "gaine" and s["look"] != "dalle" and s["z0"] > 0.9).batit()


#: L'habit d'office des zones ajoutées : feuille, teinte, maille.
OFFICE = {"plinthe": ("portor", None, 2.0), "boiserie": ("noyer", (0.85, 0.80, 0.75), 1.6), "cimaise": ("noyer", None, 2.0), "soie": ("damas", None, 1.4), "enduit": ("ivoire", (0.50, 0.44, 0.37), 1.4),
          "tapis": ("tapis", None, 1.4), "dalles": ("ivoire", (0.42, 0.38, 0.33), 1.6), "plafond": ("ivoire", (0.55, 0.50, 0.48), 1.8), "nez": ("noyer", None, 1.6)}


def sorte_office(look, axe, sens, x, y, z):
    """Boiserie et soie pour le public, boiserie et enduit pour le service : au nord de y = 28, et derrière les murs du dehors."""
    service = y > 28 or look in ("coulisse", "mur")
    z = z - 3.6 if z > 3.55 else z
    if axe == 2:
        return "plafond" if sens < 0 else "dalles" if service else "tapis"
    return "nez" if look == "dalle" else "plinthe" if z < 0.12 else "boiserie" if z < 1.02 else "cimaise" if z < 1.10 or z > 2.84 else "enduit" if service else "soie"


def neuf():
    """Ce qu'on ajoute au lieu dans maps.ts s'habille d'office : pièces, murs, passages, et les meubles qu'aucune pièce n'a pris."""
    batit_neuf(k, PLAN, (*CLOISONS, "cloison", "dalle"), ICI / "connu.json", (0.6, 0.6, 45.4, 39.4), sorte_office, OFFICE, ([], [28.0], [0.12, 1.02, 1.10, 2.84, 3.72, 4.62, 4.70]))
    encadre(k, PLAN, CLOISONS, ICI / "connu.json", (0.6, 0.6, 45.4, 39.4), 0.14, 0.05, "noyer")
    for g, b in enumerate(PLAN.meubles("bac", z0=0)):
        bac(*b, 80 + g)
    for look, f in (("paravent", paravent), ("ilot", ilot)):
        for q in PLAN.meubles(look, z0=0):
            f(*q)
    for p in PLAN.meubles("paravent", z0=1.12):
        paravent(*p, bas=1.12)


def construit_autour():
    """L'entrée, les ailes et le côté service : un second fichier, dans les mêmes feuilles."""
    global k
    # Ces modules se servent de celui-ci, avec son `k` : il ne faut pas qu'ils en chargent un second.
    sys.modules.setdefault("kit", sys.modules[__name__])
    import ailes
    import entree

    salle, k = k, Kit()
    PESE.clear()
    for piece in (entree.entree, ailes.machines, ailes.bar, ailes.couloir, ailes.coffre, ailes.reserves, ailes.mezzanine, gaines, neuf):
        pese(piece)()
    m, noms = k.reuni(), poids()
    k = salle
    return m, noms


def construit_seul(piece):
    """Une pièce à part, à l'origine : le jeu la pose lui-même."""
    global k
    salle, k = k, Kit()
    piece()
    m, k = k.reuni(), salle
    return m


# --- Cuisson ------------------------------------------------------------------------------------------------
def cuit(m, un, moyens, vue=None, autour=None, meuble=None):
    """Creux et lumière des lustres, par sommet, avec Cycles. Rend, pour la salle puis pour un lustre : creux, lumière linéaire, part du grand lustre ; puis les creux du reste, et ceux du meuble de caisse."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    mats = []
    # Une matière par feuille, à sa couleur moyenne : c'est elle que renvoie le rebond.
    for f in FEUILLES:
        mat = bpy.data.materials.new(f)
        mat.use_nodes = True
        b = mat.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*[min(0.9, c * 1.2) for c in moyens[f]["moyen"]], 1)
        b.inputs["Roughness"].default_value = 0.6
        mats.append(mat)

    def objet(nom, m):
        me = bpy.data.meshes.new(nom)
        me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
        me.normals_split_custom_set_from_vertices(m["n"].tolist())
        for q in mats:
            me.materials.append(q)
        me.polygons.foreach_set("material_index", m["lay"][m["tri"][:, 0]].astype(np.int32))
        o = bpy.data.objects.new(nom, me)
        s.collection.objects.link(o)
        return o
    o = objet("salle", m)
    # Le reste du casino : ses creux seulement. Il se retire avant les lampes, dont il ne reçoit rien.
    voisin = objet("autour", autour) if autour else None
    # Les six lustres, à leur place : ils se font de l'ombre et en font à la salle. Le premier reçoit sa propre cuisson.
    pendus = [objet("lustre", un)]
    for x, y, z, e in LUSTRES[1:]:
        q = bpy.data.objects.new("lustre", pendus[0].data)
        s.collection.objects.link(q)
        pendus.append(q)
    for q, (x, y, z, e) in zip(pendus, LUSTRES):
        q.location, q.scale = (x, y, z), (e, e, e)
    # Murs pleins derrière l'habillage, et les volumes que le jeu dessine lui-même.
    v, f = [], []

    def bloc(x0, y0, z0, x1, y1, z1):
        i = len(v)
        v.extend([(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
        f.extend([tuple(i + q for q in c) for c in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))])
    bloc(0, 0, -0.2, 46, 40, -0.02), bloc(98, -2, -0.2, 102, 2, -0.001)
    for x, y in ((17.2, 14.2), (29.2, 20.8)):
        bloc(x - 0.8, y - 0.8, 0.72, x + 0.8, y + 0.8, 0.84), bloc(x - 0.2, y - 0.2, 0, x + 0.2, y + 0.2, 0.72)
    for q in ((0.6, 0.6, 11.85, 31.15), (34.15, 0.6, 45.4, 31.15), (12, 0.6, 34, 7.9), (12, 28.1, 34, 31.15)):
        bloc(q[0], q[1], 3.40, q[2], q[3], 3.58)
    d = bpy.data.meshes.new("dehors")
    d.from_pydata(v, [], f)
    s.collection.objects.link(bpy.data.objects.new("dehors", d))

    def passe(o, nom, genre, **kw):
        me = o.data
        n = len(me.vertices)
        for q in s.objects:
            q.select_set(q is o)
        bpy.context.view_layer.objects.active = o
        a = me.color_attributes.new(nom, "FLOAT_COLOR", "POINT")
        me.color_attributes.active_color = a
        t = time.time()
        bpy.ops.object.bake(type=genre, target="VERTEX_COLORS", **kw)
        b = np.empty(n * 4, np.float32)
        me.color_attributes[nom].data.foreach_get("color", b)
        print(f"cuisson {o.name}, {nom} : {time.time() - t:.0f} s", flush=True)
        return b.reshape(n, 4)[:, :3].astype(float)
    s.cycles.samples = 48
    # Le meuble de caisse, seul sur un bout de sol, loin de tout.
    s.world.light_settings.distance = 0.5
    seul = objet("caisse", meuble)
    seul.location = (100, 0, 0)
    creux3 = passe(seul, "creux", "AO")[:, 0]
    s.collection.objects.unlink(seul)
    s.world.light_settings.distance = 0.9
    if "--autour" not in opt:
        creux, creux1 = passe(o, "creux", "AO")[:, 0], passe(pendus[0], "creux", "AO")[:, 0]
    creux2 = None
    if voisin:
        s.cycles.samples = 32
        creux2 = passe(voisin, "creux", "AO")[:, 0]
        s.collection.objects.unlink(voisin)
        if "--autour" in opt:
            return None, None, creux2, creux3
    # Chaque lustre : une boule de lumière chaude à la place de ses bougies. Celles du grand, qui peut tomber, se cuisent à part.
    grand, autres = [], []
    for i, (x, y, z, e) in enumerate(LUSTRES):
        for dz, p in ((0.45, 150), (0.95, 70)):
            l = bpy.data.lights.new("l", "POINT")
            l.energy, l.color, l.shadow_soft_size = p * e ** 1.5, (1.0, 0.66, 0.34), 0.28 * e
            q = bpy.data.objects.new("l", l)
            q.location = (x, y, z + dz * e)
            s.collection.objects.link(q)
            (autres if i else grand).append(q)
    # Les coquilles éclairent vers le haut, et le mur derrière elles.
    for x, y, rot in APPLIQUES:
        l = bpy.data.lights.new("l", "SPOT")
        l.energy, l.color, l.shadow_soft_size, l.spot_size, l.spot_blend = 9, (1.0, 0.62, 0.30), 0.05, math.radians(165), 1.0
        q = bpy.data.objects.new("l", l)
        a = math.radians(rot)
        q.location, q.rotation_euler = (x + 0.12 * math.sin(a), y - 0.12 * math.cos(a), 2.36), (math.pi, 0, 0)
        s.collection.objects.link(q)
        autres.append(q)
    s.cycles.samples = 64
    s.cycles.max_bounces = 4
    s.cycles.sample_clamp_indirect = 4
    parts = []
    for nom, lampes in (("grand", grand), ("autres", autres)):
        for q in grand + autres:
            q.hide_render = q not in lampes
        parts.append(passe(o, nom, "DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}))
    for q in grand + autres:
        q.hide_render = False
    lum = parts[0] + parts[1]
    part = parts[0].max(1) / np.maximum(lum.max(1), 1e-6)
    lum1 = passe(pendus[0], "lui-même", "DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    if vue:
        cam = bpy.data.cameras.new("c")
        cam.lens = 20
        c = bpy.data.objects.new("c", cam)
        c.location, c.rotation_euler = (14.0, 11.0, 1.9), (math.radians(97), 0, math.radians(-52))
        s.collection.objects.link(c)
        s.camera = c
        s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = 960, 540, 100
        s.cycles.samples = 32
        s.render.filepath = vue
        bpy.ops.render.render(write_still=True)
    return (creux, lum, part), (creux1, lum1, np.ones(len(creux1))), creux2, creux3


# --- Rangement ----------------------------------------------------------------------------------------------
def ecrit(m, creux, lum, part, fichier, entier=False, plafond=None, secteurs=None):
    """Par secteur, d'abord ce qui se voit à tous les crans, puis le détail : le cran bas s'arrête avant."""
    c = m["p"][m["tri"]].mean(1)
    haut = c[:, 2] > 2.95
    lx, ly = c[:, 0], c[:, 1]
    secteur = np.where(haut, np.where(c[:, 2] > 6.3, 5, 4), (lx > 23) * 1 + (ly > 18) * 2)
    if entier:
        # Le plafond bas fait un morceau à part : le jeu le retire pour regarder d'en haut.
        secteur = (c[:, 2] > plafond) * 1 if plafond else secteur * 0
    if secteurs is not None:
        # Donnés triangle par triangle par celui qui a bâti.
        secteur = np.asarray(secteurs)
    ordre = np.lexsort((m["fin"], secteur))
    tri = m["tri"][ordre]
    # Lumière en racine, sur un maximum commun : les ombres gardent leur finesse.
    haute = lum.max(1)[m["eff"][:, 1] > 0.5]
    fort = float(np.percentile(haute, 99.5)) if len(haute) else 1.0
    z = m["p"][:, 2]
    t = np.clip((z - SOIE) / (PLEIN - SOIE), 0, 1)
    if not entier:
        lum = lum * (t * t * (3 - 2 * t))[:, None]
    lumq = np.sqrt(np.clip(lum / fort, 0, 1))
    pos = np.stack([m["p"][:, 0], m["p"][:, 2], -m["p"][:, 1]], 1)
    nor = np.stack([m["n"][:, 0], m["n"][:, 2], -m["n"][:, 1]], 1)
    lo, hi = pos.min(0), pos.max(0)
    ech = (hi - lo) / 65535
    # Une feuille se répète : chaque triangle repart de son premier tour, et les coordonnées tiennent sur 16 bits. Plage : 0 à 32 tours.
    uv = m["uv"][tri]
    uv = (uv - np.floor(uv.min(1, keepdims=True) + 1e-6)).clip(0).reshape(-1, 2)
    assert uv.max() < 32, uv.max()
    col = np.sqrt(np.clip(m["col"] / 2, 0, 1))
    champs = [np.round((pos - lo) / ech).astype(np.uint16)]
    octets = [np.concatenate([np.round(nor * 127).astype(np.int8).view(np.uint8), (m["lay"] + 16 * np.round(np.clip(part, 0, 1) * 15).astype(int))[:, None].astype(np.uint8)], 1),
              np.concatenate([np.round(col * 255).astype(np.uint8), np.round(np.clip(creux, 0, 1) * 255).astype(np.uint8)[:, None]], 1),
              np.concatenate([np.round(lumq * 255 * (m["eff"][:, 1:2] > 0.5)).astype(np.uint8), np.round(m["eff"][:, 0:1] * 100 + 128 * (m["eff"][:, 1:2] > 0.5)).astype(np.uint8)], 1)]
    coin = tri.ravel()
    ligne = np.concatenate([champs[0].view(np.uint8).reshape(len(pos), 6)[coin], np.round(uv * 2047).astype(np.uint16).view(np.uint8).reshape(len(coin), 4), *[o[coin] for o in octets]], 1)
    u, inv = np.unique(ligne, axis=0, return_inverse=True)
    idx = inv.ravel()
    vus, prem = np.unique(idx, return_index=True)
    rang = np.empty(len(u), int)
    rang[vus[np.argsort(prem)]] = np.arange(len(u))
    u, idx = u[np.argsort(rang)], rang[idx]
    parts = []
    for s in range(int(secteur.max()) + 1 if secteurs is not None else 2 if plafond else 1 if entier else 6):
        q = np.flatnonzero(secteur[ordre] == s)
        bas = int((~m["fin"][ordre][q]).sum())
        parts.append(dict(de=int(q[0]) * 3, bas=bas * 3, tout=len(q) * 3))
    blocs = [u[:, 0:6], u[:, 6:10], u[:, 10:14], u[:, 14:18], u[:, 18:22]]
    bin_, vues = bytearray(), []
    for b in blocs + [idx.astype(np.uint32).view(np.uint8)]:
        while len(bin_) % 4:
            bin_.append(0)
        vues.append(dict(buffer=0, byteOffset=len(bin_), byteLength=b.size))
        bin_ += np.ascontiguousarray(b).tobytes()
    while len(bin_) % 4:
        bin_.append(0)
    tete = dict(asset=dict(version="2.0", generator="atelier Tripot"), buffers=[dict(byteLength=len(bin_))], bufferViews=vues,
                extras=dict(sommets=len(u), indices=len(idx), bas=lo.round(5).tolist(), pas=ech.tolist(), fort=round(fort, 4), parts=parts, feuilles=FEUILLES))
    j = json.dumps(tete, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    fichier.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(bin_), 0x004E4942) + bin_)
    print(f"{fichier.name} : {len(u)} sommets, {len(tri)} triangles dont {int((~m['fin']).sum())} au cran bas, {fichier.stat().st_size // 1024} Ko")
    print("  par secteur (bas, tout) :", [(p["bas"] // 3, p["tout"] // 3) for p in parts])


if __name__ == "__main__":
    t = time.time()
    m = construit()
    print(f"assemblé en {time.time() - t:.1f} s : {len(m['p'])} sommets, {len(m['tri'])} triangles", flush=True)
    print("  " + ", ".join(f"{q} {a}/{b}" for q, (a, b) in sorted(poids().items(), key=lambda x: -x[1][0])))
    moyens = json.loads(Path("/atelier/images/salle.json").read_text())
    vue = next((o[6:] for o in opt if o.startswith("--vue=")), None)
    autour, noms = construit_autour()
    print(f"autour : {len(autour['p'])} sommets, {len(autour['tri'])} triangles ; " + ", ".join(f"{q} {a}/{b}" for q, (a, b) in noms.items()), flush=True)
    maquette.demande(opt, autour, "/atelier/images/salle.json")
    if "--poids" in opt:
        sys.exit()
    un, meuble = construit_seul(lustre), construit_seul(caisse)
    vide = lambda q: (np.zeros((len(q["p"]), 3)), np.zeros(len(q["p"])))
    if "--sans-cuisson" in opt:
        a, b = ((np.ones(len(q["p"])), np.full((len(q["p"]), 3), 0.5), np.ones(len(q["p"])) * 0.5) for q in (m, un))
        c, d = np.ones(len(autour["p"])), np.ones(len(meuble["p"]))
    else:
        a, b, c, d = cuit(m, un, moyens, vue, autour, meuble)
    if "--autour" not in opt:
        ecrit(m, *a, Path("/atelier/models/salle/casino.glb"))
        ecrit(un, *b, Path("/atelier/models/salle/lustre.glb"), entier=True)
    ecrit(autour, c, *vide(autour), Path("/atelier/models/salle/autour.glb"), entier=True, plafond=3.27)
    ecrit(meuble, d, *vide(meuble), Path("/atelier/models/salle/caisse.glb"), entier=True)
