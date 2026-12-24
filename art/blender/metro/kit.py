"""
Le métro, bâti d'un coup. La station se lit dans packages/shared/src/games/theheist/maps.ts, par scripts/theheist/volumes.ts : murs, quais, galeries et dalles
sortent des volumes eux-mêmes, face par face, sans rien dessiner de caché. Le reste est posé dessus. Rien ici n'arrête personne.

    sh art/blender/metro.sh kit [--poids] [--sans-cuisson]
Écrit /atelier/models/metro/metro.glb et rame.glb (une voiture). Aucune lumière cuite : seuls les creux le sont. Feuilles : matieres.py.
"""
import json
import math
import sys
import time
from pathlib import Path

import numpy as np

ICI = Path(__file__).parent
sys.path[:0] = [str(ICI.parent / "salle")]
import outils  # noqa: E402

INFOS = json.loads(Path("/atelier/images/metro.json").read_text())
outils.FEUILLES[:] = list(INFOS)
outils.COTES.clear()
outils.COTES.update({f: tuple(i["cote"]) for f, i in INFOS.items()})
import kit as K  # noqa: E402
from outils import X, Y, Z  # noqa: E402
import maquette  # noqa: E402
from plan import Maconnerie, Plan  # noqa: E402

k = K.k
opt = K.opt
PLAN = Plan()
ici = PLAN.ici
#: Sol des quais, hauteur sous voûte aux murs, et ce qu'elle monte au milieu.
P, NAISSANCE, FLECHE = 1.1, 6.72, 1.62
X0, X1, Y0, Y1 = 0.6, 55.4, 0.6, 32.4

# --- Teintes ------------------------------------------------------------------------------------------------
BLANC, SALE, FUMEE = (1.28, 1.24, 1.15), (0.52, 0.48, 0.42), (0.70, 0.67, 0.60)
ROUGE, CREME, OCRE, BRUN = (0.36, 0.075, 0.06), (0.95, 0.84, 0.64), (0.50, 0.30, 0.10), (0.26, 0.15, 0.095)
GRIS, FER, VERNIS = (0.30, 0.30, 0.31), (0.070, 0.066, 0.066), (0.9, 0.85, 0.8)
PLATRE, ENCRE = (0.86, 0.78, 0.64), (0.035, 0.040, 0.055)


def pose_mur(cote, x0, y0, x1, y1):
    """Pose et longueur d'une face vue de l'extérieur (s, n, o, e) d'un rectangle."""
    return {"s": (k.pose(x0, y0, 0, 0), x1 - x0), "n": (k.pose(x1, y1, 0, 180), x1 - x0), "o": (k.pose(x0, y1, 0, -90), y1 - y0), "e": (k.pose(x1, y0, 0, 90), y1 - y0)}[cote]


def tendu(x0, x1, z0, z1, y, feuille, t, w=None, h=None):
    """Une feuille entière étirée pour tomber juste. Elle regarde -y."""
    cu, cv = outils.COTES[feuille]
    w, h = w or cu, h or cv
    k.mail(np.array([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]), np.broadcast_to((0, -1, 0), (4, 3)), [(0, 0), (w, 0), (w, h), (0, h)], feuille, [(0, 1, 2), (0, 2, 3)], t)


def mol(x0, x1, z0, z1, out, feuille="gres", y=0.0, t=None, bouts=True, pas=0):
    k.baguette(x0, x1, z0, z1, out, y=y, feuille=feuille, dessus=feuille, bouts=bouts, pas=pas, teinte=t)


def affiche(x, z0, l, h, n, y=0.0):
    """Une affiche peinte (voir matieres.py), collée devant le plan y."""
    u, v = (n % 4) * 0.6 + 0.012, (n // 4 % 2) * 0.8 + 0.012
    k.mail(np.array([(x - l / 2, y, z0), (x + l / 2, y, z0), (x + l / 2, y, z0 + h), (x - l / 2, y, z0 + h)]), np.broadcast_to((0, -1, 0), (4, 3)), [(u, v), (u + 0.576, v), (u + 0.576, v + 0.776), (u, v + 0.776)], "affiches", [(0, 1, 2), (0, 2, 3)], (0.92, 0.92, 0.92))


# --- Les volumes, face par face ------------------------------------------------------------------------------
MACONS = ("quai", "mur", "tunnel", "carrelage", "technique", "dalle")
#: Coupes ajoutées pour poser bandes et bordures : [x], [y], [z].
COUPES = ([], [13.42, 13.74, 17.26, 17.58, 25.3], [P + 0.34, P + 1.12, P + 1.20, 3.62, 3.74, 4.9])
#: feuille, teinte, maille
SORTES = {
    "granito": ("granito", (1.60, 1.56, 1.48), 1.6), "bord": ("ivoire", (0.72, 0.66, 0.56), 2.0), "bande": ("gres", (1.75, 1.45, 0.95), 1.6), "sol": ("beton", (0.95, 0.87, 0.76), 1.8), "ballast": ("ballast", (0.9, 0.88, 0.85), 1.8),
    "galerie": ("beton", (0.40, 0.36, 0.32), 1.2), "faience": ("faience", BLANC, 1.8), "haute": ("faience", FUMEE, 2.4), "fosse": ("faience", SALE, 1.6), "plinthe": ("gres", None, 1.8), "liteau": ("gres", (1.25, 1.1, 0.9), 2.4),
    "bas": ("beton", BRUN, 1.6), "filet": ("beton", (0.80, 0.55, 0.28), 2.4), "peint": ("beton", (0.88, 0.76, 0.58), 1.6), "plafond": ("beton", (0.62, 0.55, 0.46), 1.8), "dessous": ("tole", (0.22, 0.19, 0.17), 1.2), "nu": ("beton", (0.66, 0.61, 0.54), 2.4),
}


def sorte(look, axe, sens, x, y, z):
    """L'habit d'un carreau de face, à son milieu : `sens` dit de quel côté elle regarde."""
    service = y > 25.29
    if axe == 2:
        if sens > 0:
            if z < 0.05:
                return "ballast" if 14 < y < 17 else "galerie"
            if look == "dalle":
                return "nu" if y > 25 else "granito"
            if service:
                return "sol"
            if 13.74 < y < 14 or 17 < y < 17.26:
                return "bord"
            return "bande" if 13.42 < y < 13.74 or 17.26 < y < 17.58 else "granito"
        return "galerie" if z < P else "dessous" if look == "dalle" and y < 25 else "plafond" if service else "liteau"
    if z < P:
        return "galerie" if not (13.9 < y < 17.1) or abs(x - 22.25) < 0.5 and not 13.99 < y < 17.01 else "fosse"
    if look == "tunnel" and z < 4.9:
        return "nu"
    if look == "dalle":
        return "liteau"
    if service or (axe == 1 and sens > 0 and y > 25.2 and look == "carrelage"):
        return "nu" if z > 4.7 else "bas" if z < P + 1.12 else "filet" if z < P + 1.20 else "peint"
    return "plinthe" if z < P + 0.34 else "faience" if z < 3.62 else "liteau" if z < 3.74 else "haute"


def maconnerie():
    Maconnerie(k, ici(*MACONS), MACONS, sorte, SORTES, COUPES, (X0, Y0, X1, Y1, 8.4), lambda axe: NAISSANCE + 0.02 if axe == 1 else 8.4,
               lambda s: s["look"] in ("carrelage", "technique") and s["z0"] > P + 0.1, (56, 33)).batit()


# --- Voûte, piliers, escaliers --------------------------------------------------------------------------------
haut = lambda y: NAISSANCE + FLECHE * math.sqrt(max(0.0, 1 - ((y - 16.5) / 15.95) ** 2))


def voute():
    ys = 16.5 - 15.9 * np.cos(np.linspace(0, math.pi, 21))
    xs = np.linspace(X0, X1, 24)
    q = np.concatenate([[0], np.cumsum([math.dist((a, haut(a)), (b, haut(b))) for a, b in zip(ys, ys[1:])])])
    k.nappe(np.array([[(x, y, haut(y)) for x in xs] for y in ys])[::-1], np.array([[(x, t) for x in xs] for t in q])[::-1], "faience", teinte=FUMEE)
    # Des arcs de grès, d'un mur à l'autre.
    for x in (3.6, 10.3, 17.2, 24.2, 31.8, 38.8, 45.7, 52.4):
        for a, b, s in ((x - 0.24, x - 0.24, -1), (x + 0.24, x + 0.24, 1)):
            P_ = np.array([[(a, y, haut(y) + 0.02), (a, y, haut(y) - 0.13)] for y in ys])
            k.nappe(P_ if s > 0 else P_[:, ::-1], np.array([[(t, 0.02), (t, 0.15)] for t in q]), "gres")
        k.nappe(np.array([[(x - 0.24, y, haut(y) - 0.13), (x + 0.24, y, haut(y) - 0.13)] for y in ys])[::-1], np.array([[(0.02, t), (0.58, t)] for t in q])[::-1], "gres")
    # La corniche, tout autour.
    for cote in "snoe":
        p, l = pose_mur({"s": "n", "n": "s", "o": "e", "e": "o"}[cote], *{"s": (X0, Y0 - 1, X1, Y0), "n": (X0, Y1, X1, Y1 + 1), "o": (X0 - 1, Y0, X0, Y1), "e": (X1, Y0, X1 + 1, Y1)}[cote])
        with p:
            if cote in "sn":
                mol(0, l, NAISSANCE - 0.22, NAISSANCE + 0.02, 0.12, bouts=False, pas=4)



def piliers():
    for s in ici("pilier"):
        x, y, z = (s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, haut(s["y0"]) + 0.05
        with k.pose(x, y):
            for r in (0, 90, 180, 270):
                with k.pose(rot=r):
                    k.face((-0.35, -0.35, P + 0.40), X, Z, 0.70, z - P - 1.0, "faience", (0.225, 0.4), pas=1.6, teinte=BLANC)
                    mol(-0.40, 0.40, P, P + 0.40, 0.05, y=-0.35)
                    for a in (-0.355, 0.305):
                        k.face((a, -0.356, P + 0.40), X, Z, 0.05, z - P - 1.0, "gres", (0.12, 0.02), pas=2.4)
                    k.face((-0.35, -0.358, 3.30), X, Z, 0.70, 0.30, "gres", (0.0, 0.0), teinte=(1.15, 1.0, 0.8))
                    # Le chapiteau s'évase sous la voûte.
                    a = np.array([[(-0.35 - e, -0.35 - e, z - 0.62 + h), (0.35 + e, -0.35 - e, z - 0.62 + h)] for h, e in ((0, 0), (0.10, 0.05), (0.40, 0.12), (0.62, 0.30))])
                    k.nappe(a, np.array([[(0, t), (0.8, t)] for t in (0.0, 0.10, 0.42, 0.68)]), "gres")


def escaliers():
    """Marches de granito, nez de laiton, contremarches de grès au sud, rouges au nord. Dessous, le mur plein des règles."""
    for s in ici("escalier"):
        l, n = s["x1"] - s["x0"], 20
        a, h = l / n, (s["z1"] - s["z0"]) / n
        droit = s["ramp"] == 1
        with k.pose(s["x0"] if droit else s["x1"], (s["y0"] + s["y1"]) / 2, s["z0"], 0 if droit else 180):
            w = (s["y1"] - s["y0"]) / 2
            for i in range(n):
                k.face((i * a, w, i * h), -Y, Z, 2 * w, h, *(("gres", (0.0, 0.0)) if droit else ("tole", (0.1, 0.2))), teinte=None if droit else ROUGE)
                k.face((i * a, -w, (i + 1) * h), X, Y, a, 2 * w, "granito", (i * 0.31, 0.1), teinte=(1.60, 1.56, 1.48))
                with k.avec(detail=True):
                    k.pave(i * a - 0.012, -w, (i + 1) * h - 0.03, i * a + 0.03, w, (i + 1) * h + 0.004, bande="mat", sans="z- x+ y- y+")
            for r, y in ((0, -w), (180, w)):
                # Le flanc : un triangle de faïence sous un limon de grès.
                p = np.array([(0, y, 0), (l, y, 0), (l, y, n * h)])
                k.mail(p, np.broadcast_to((0, -1 if r == 0 else 1, 0), (3, 3)), [(q[0], q[2]) for q in p], "faience", [(0, 1, 2)] if r == 0 else [(0, 2, 1)], BLANC)
                e = 0.045 if r == 0 else -0.045
                q = np.array([(0, y - e, -0.02), (l, y - e, n * h - 0.02), (l, y - e, n * h + 0.16), (0, y - e, 0.20)])
                k.mail(q, np.broadcast_to((0, -1 if r == 0 else 1, 0), (4, 3)), [(0, 0.02), (l * 1.13, 0.02), (l * 1.13, 0.15), (0, 0.15)], "gres", [(0, 1, 2), (0, 2, 3)] if r == 0 else [(0, 2, 1), (0, 3, 2)])
                # Son dessus.
                t = np.array([(0, y - e, 0.20), (l, y - e, n * h + 0.16), (l, y + e, n * h + 0.16), (0, y + e, 0.20)])
                k.mail(t, np.broadcast_to((-0.46, 0, 0.89), (4, 3)), [(0, 0.02), (l, 0.02), (l, 0.11), (0, 0.11)], "gres", [(0, 1, 2), (0, 2, 3)] if r == 0 else [(0, 2, 1), (0, 3, 2)])
            k.face((l, -w, 0), Y, Z, 2 * w, n * h, "faience", pas=1.8, teinte=BLANC)


def rampes():
    for s in ici("rampe"):
        r = s["ramp"]
        lx, ly = s["x1"] - s["x0"], s["y1"] - s["y0"]
        # Elle monte vers : 1 est, 2 nord, 3 ouest, 4 sud.
        montee, large = (lx, ly) if r in (1, 3) else (ly, lx)
        with k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, 0, {1: 0, 2: 90, 3: 180, 4: -90}[r]):
            h = s["z1"] - s["z0"]
            q = np.array([(-montee / 2, -large / 2, 0), (montee / 2, -large / 2, h), (montee / 2, large / 2, h), (-montee / 2, large / 2, 0)])
            k.mail(q, np.broadcast_to(np.array((-h, 0, montee)) / math.hypot(h, montee), (4, 3)), [(0, 0), (math.hypot(h, montee), 0), (math.hypot(h, montee), large), (0, large)], "beton", [(0, 1, 2), (0, 2, 3)], (0.5, 0.45, 0.39))
            for y, t in ((-large / 2, 1), (large / 2, -1)):
                p = np.array([(-montee / 2, y, 0), (montee / 2, y, 0), (montee / 2, y, h)])
                k.mail(p, np.broadcast_to((0, -t, 0), (3, 3)), [(v[0], v[2]) for v in p], "beton", [(0, 1, 2)] if t > 0 else [(0, 2, 1)], (0.45, 0.41, 0.36))


def passerelle():
    d = next(s for s in ici("dalle") if s["y0"] < 20)
    for s in ici("rail"):
        long_x = s["x1"] - s["x0"] > s["y1"] - s["y0"]
        l = max(s["x1"] - s["x0"], s["y1"] - s["y0"]) - 0.08
        with k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, s["z0"], 0 if long_x else 90):
            n = max(1, round(l / 1.6))
            for i in range(n + 1):
                x = -l / 2 + l * i / n
                k.tube([(x, 0, 0), (x, 0, 0.88)], 0.022, 6, "tole", None, teinte=FER)
            k.tube([(-l / 2, 0, 0.88), (l / 2, 0, 0.88)], 0.030, 8, bande="poli")
            for z in (0.12, 0.62):
                k.tube([(-l / 2, 0, z), (l / 2, 0, z)], 0.012, 5, "tole", None, teinte=FER)
            with k.avec(detail=True):
                m = round(l / 0.4)
                for i in range(m + 1):
                    x = -l / 2 + l * i / m
                    k.face((x - 0.008, -0.004, 0.12), X, Z, 0.016, 0.50, "tole", teinte=FER)
                    k.face((x + 0.008, 0.004, 0.12), -X, Z, 0.016, 0.50, "tole", teinte=FER)
    # Les poutres rivetées qui la portent, au ras de ses bords.
    for x, r in ((d["x0"], -90), (d["x1"], 90)):
        with k.pose(x, (d["y0"] + d["y1"]) / 2, 0, r):
            l = (d["y1"] - d["y0"]) / 2
            for i in range(9):
                w = 2 * l / 9
                tendu(-l + i * w, -l + (i + 1) * w, 4.62, 5.10, -0.02, "tole", ROUGE, h=0.45)
            k.face((l, 0.10, 4.62), -X, Z, 2 * l, 0.29, "tole", teinte=GRIS)
            k.face((-l, 0.10, 4.62), X, -Y, 2 * l, 0.12, "tole", teinte=GRIS)
    b = ici("banquette")[0]
    with k.pose((b["x0"] + b["x1"]) / 2, (b["y0"] + b["y1"]) / 2, b["z0"], 90):
        banc(b["y1"] - b["y0"], b["x1"] - b["x0"], b["z1"] - b["z0"])


def banc(l, w, h):
    """Un banc plein : lattes dessus, flancs de noyer à panneaux."""
    k.face((-l / 2 - 0.01, -w / 2 - 0.01, h), X, Y, l + 0.02, w + 0.02, "lattes", (0, 0), pas=1.8)
    for r, a, b in ((0, l, w), (180, l, w), (90, w, l), (-90, w, l)):
        with k.pose(rot=r):
            for i in range(n := max(1, round(a / 1.2))):
                tendu(-a / 2 + i * a / n, -a / 2 + (i + 1) * a / n, 0.05, h - 0.05, -b / 2, "boiserie", (0.9, 0.85, 0.8))
            mol(-a / 2, a / 2, h - 0.06, h, 0.02, "noyer", y=-b / 2)
            mol(-a / 2, a / 2, 0, 0.06, 0.02, "gres", y=-b / 2)


def voie():
    for y in (14.9, 16.1):
        k.pave(X0, y - 0.035, 0.05, X1, y + 0.035, 0.16, "moulures", bande="mat", sans="z- x- x+", pas=4.0)
    for i, x in enumerate(np.arange(1.2, 55.2, 0.85)):
        if 21.4 < x < 23.1:
            continue
        with k.avec(detail=i % 2 == 1):
            k.pave(x - 0.12, 14.45, 0.0, x + 0.12, 16.55, 0.06, "noyer", sans="z-", teinte=(0.20, 0.18, 0.16))
    p = ici("platelage")[0]
    k.pave(p["x0"], p["y0"], 0, p["x1"], p["y1"], p["z1"], "lattes", sans="z-", teinte=(0.55, 0.50, 0.46))


# --- Ce qu'on pose sur les murs ------------------------------------------------------------------------------
def enseignes():
    """Quatre plaques d'émail pendues au-dessus des quais. Qui marche vers l'escalier voit l'escalier et sa flèche ; de l'autre côté, la rame."""
    for x, y in ((11, 11.5), (45, 11.5), (11, 19.8), (45, 19.8)):
        with k.pose(x, y, 4.18, -90 if x < 28 else 90):
            k.pave(-0.95, -0.03, 0, 0.95, 0.03, 0.44, "ivoire", teinte=(0.05, 0.055, 0.10))
            for a, b, c, d in ((-0.92, 0.92, 0.025, 0.04), (-0.92, 0.92, 0.40, 0.415), (-0.92, -0.905, 0.04, 0.40), (0.905, 0.92, 0.04, 0.40)):
                for r in (0, 180):
                    with k.pose(rot=r):
                        k.face((a, -0.034, c), X, Z, b - a, d - c, "ivoire", teinte=CREME)
            t = dict(feuille="ivoire", teinte=CREME)
            for i in range(4):
                k.face((-0.62 + i * 0.13, -0.034, 0.09), X, Z, 0.13, 0.07 * (i + 1), **t)
            k.face((0.36, -0.034, 0.09), X, Z, 0.07, 0.16, **t)
            k.mail([(0.25, -0.034, 0.23), (0.54, -0.034, 0.23), (0.395, -0.034, 0.37)], np.broadcast_to((0, -1, 0), (3, 3)), [(0, 0), (0.3, 0), (0.15, 0.15)], "ivoire", [(0, 1, 2)], CREME)
            with k.pose(rot=180):
                k.face((-0.46, -0.034, 0.10), X, Z, 0.92, 0.24, **t)
                for i in range(4):
                    k.face((-0.40 + i * 0.21, -0.036, 0.19), X, Z, 0.16, 0.10, "ivoire", teinte=(0.05, 0.055, 0.10))
            for a in (-0.7, 0.7):
                k.tube([(a, 0, 0.44), (a, 0, haut(y) - 4.18)], 0.010, 4, "tole", None, teinte=FER)


def portes():
    """Un encadrement de grès autour de chaque passage ; de tôle autour des bouches basses et des portes de service."""
    for s in ici("carrelage", "technique"):
        if s["z0"] < P + 0.1:
            continue
        lx, ly, h = s["x1"] - s["x0"], s["y1"] - s["y0"], s["z0"]
        l, e = max(lx, ly) / 2 - 0.05, min(lx, ly) / 2 - 0.01
        bas = h < 2.5
        with k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, 0, 0 if lx > ly else 90):
            for r in (0, 180):
                quai = s["look"] == "carrelage" and (s["y0"] < 7 or r == 0)
                with k.pose(rot=r):
                    w, out, f, t = (0.07, 0.025, "tole", FER) if bas else (0.20, 0.05, "gres", None) if quai else (0.10, 0.035, "tole", (0.30, 0.10, 0.06))
                    for a, b in ((-l - w, -l), (l, l + w)):
                        mol(a, b, P, h, out, f, y=-e, t=t)
                    mol(-l - w, l + w, h, h + w, out + 0.01, f, y=-e, t=t)
                    if quai and not bas:
                        # Un claveau, au milieu.
                        k.pave(-0.12, -e - 0.10, h - 0.02, 0.12, -e, h + 0.30, "gres", sans="y+", teinte=(1.2, 1.05, 0.85))


#: Affiches des murs : (mur, abscisses). Les mêmes places que dans details-metro.ts.
SUD, HALL, QUAI_A, QUAI_B = (0.6, 180), (6.0, 0), (6.3, 180), (25.0, 0)
AFFICHES = [(SUD, (13.8, 16.5, 38.6)), (HALL, (4.2, 18.7, 22.6, 30.2, 38.6, 50.6)), (QUAI_A, (15.4, 18.8, 22.0, 24.6, 31.2, 34.0, 38.4, 48.0)), (QUAI_B, (2.4, 13.7, 17.2, 26.2, 36.6, 41.0, 43.6, 51.2, 52.9))]
BOUTS = [(X0, 90, (12.3, 21.3, 3.0)), (X1, -90, (12.0, 19.2, 3.0))]


def murs():
    n = 0

    # Une porte percée dans maps.ts chasse l'affiche qui était là ; les autres gardent la leur.
    perces = {y: PLAN.passages("x", plan, X0, X1, ("carrelage", "mur"), P) for (y, _), plan in ((SUD, 0.3), (HALL, 6.15), (QUAI_A, 6.15), (QUAI_B, 25.15))}
    libre = lambda y, x: not any(a - 0.88 < x < b + 0.88 for a, b, _, h in perces[y] if h > 1.5)

    def cadre(x, pose=True):
        nonlocal n
        if not pose:
            n += 1
            return
        l, h, z = 1.16, 1.54, P + 0.78
        affiche(x, z, l, h, [0, 5, 2, 7, 3, 4, 1, 6][n % 8], -0.012)
        n += 1
        for a, b in ((x - l / 2 - 0.09, x - l / 2), (x + l / 2, x + l / 2 + 0.09)):
            mol(a, b, z, z + h, 0.05, bouts=False)
        for a, b in ((z - 0.09, z), (z + h, z + h + 0.09)):
            mol(x - l / 2 - 0.09, x + l / 2 + 0.09, a, b, 0.055)
    for (y, r), xs in AFFICHES:
        for x in xs:
            with k.pose(x, y, 0, r):
                cadre(0, libre(y, x))
    for x, r, ys in BOUTS:
        for y in ys:
            with k.pose(x, y, 0, r):
                cadre(0)
    # Les cadres des grandes mosaïques, dessinées par le jeu, et des pilastres entre elles.
    for x, y, r, z, l, h in ((6.2, Y0, 180, 4.55, 9.0, 4.02), (44.6, Y0, 180, 4.55, 9.0, 4.02), (X0, 7.6, 90, 5.05, 4.6, 2.6), (X1, 7.4, -90, 5.05, 4.6, 2.6), (X0, 20.0, 90, 5.35, 4.0, 2.26), (X1, 20.0, -90, 5.35, 4.0, 2.26)):
        with k.pose(x, y, 0, r):
            for a, b in ((-l / 2 - 0.16, -l / 2), (l / 2, l / 2 + 0.16)):
                mol(a, b, z - h / 2, z + h / 2, 0.07, bouts=False, pas=2)
            for a, b in ((z - h / 2 - 0.16, z - h / 2), (z + h / 2, z + h / 2 + 0.16)):
                mol(-l / 2 - 0.16, l / 2 + 0.16, a, b, 0.08, pas=2)
    for x in (1.3, 14.9, 21.7, 33.4, 53.4):
        with k.pose(x, Y0, 0, 180):
            mol(-0.24, 0.24, P + 0.34, NAISSANCE - 0.22, 0.07, bouts=False, pas=2.4)
            mol(-0.30, 0.30, P, P + 0.42, 0.10)
            mol(-0.30, 0.30, NAISSANCE - 0.55, NAISSANCE - 0.20, 0.11)
    # Les tuyaux du couloir de service.
    for z, r, t in ((4.32, 0.055, (0.40, 0.14, 0.08)), (4.18, 0.040, GRIS), (4.07, 0.028, OCRE)):
        k.tube([(x, 28.42, z) for x in np.linspace(X0, X1, 12)], r, 7, "tole", None, teinte=t)
    for x in np.arange(3.0, 55, 5.2):
        k.pave(x - 0.03, 28.33, 4.02, x + 0.03, 28.5, 4.42, "tole", sans="y+", teinte=FER)


# --- Meubles ------------------------------------------------------------------------------------------------
def boite(s):
    """Pose un volume : son grand côté le long de x, son milieu à l'origine, son pied au sol. Rend longueur, profondeur, hauteur."""
    lx, ly = s["x1"] - s["x0"], s["y1"] - s["y0"]
    return k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, s["z0"], 0 if lx >= ly else 90), max(lx, ly), min(lx, ly), s["z1"] - s["z0"]


def panneaux(liste, g=0):
    """Les cloisons d'affichage : un bâti de noyer, une plinthe de tôle, des affiches des deux côtés. Côté service, de simples lames de tôle."""
    for i, s in enumerate(liste):
        p, l, e, h = boite(s)
        y = (s["y0"] + s["y1"]) / 2
        with p:
            e, a = e / 2, l / 2
            if h < 1.5:
                # Le bandeau au-dessus d'une vitrine.
                k.pave(-a, -e, 0, a, e, h, "noyer", teinte=VERNIS)
                for r in (0, 180):
                    with k.pose(rot=r):
                        mol(-a, a, 0.0, 0.08, 0.010, "noyer", y=-e, bouts=False)
                        mol(-a, a, h - 0.10, h, 0.012, "noyer", y=-e, bouts=False)
                        k.face((-a + 0.08, -e - 0.004, 0.14), X, Z, l - 0.16, h - 0.30, "tole", teinte=ENCRE)
                continue
            service = y > 25.3
            t = (0.30, 0.22, 0.14) if service else ROUGE if y < 14 else OCRE
            n = max(1, round(l / 1.15))
            w = l / n
            for r in (0, 180):
                with k.pose(rot=r):
                    for j in range(n):
                        x0 = -a + j * w
                        if service:
                            tendu(x0, x0 + w, 0.10, h - 0.08, -e + 0.02, "tole", t, h=0.9)
                        else:
                            tendu(x0, x0 + w, 0.10, 0.52, -e + 0.01, "tole", t, h=0.45)
                            k.face((x0, -e + 0.012, 0.52), X, Z, w, h - 0.62, "noyer", (x0, 0.3 * i), teinte=VERNIS)
                            affiche(x0 + w / 2, 0.62, min(0.96, w - 0.16), 1.28, (i * 3 + j * 5 + (r > 0) * 2) % 8, -e + 0.004)
                    for j in range(n + 1):
                        x = np.clip(-a + j * w, -a + 0.035, a - 0.035)
                        k.pave(x - 0.035, -e, 0, x + 0.035, -e + 0.03, h - 0.08, "tole" if service else "noyer", sans="y+ z- z+", teinte=FER if service else VERNIS)
                    if not service:
                        mol(-a, a, 0.50, 0.55, 0.012, y=-e, bouts=False)
            k.pave(-a - 0.012, -e - 0.02, h - 0.09, a + 0.012, e + 0.02, h, "tole" if service else "noyer", teinte=FER if service else VERNIS)
            k.pave(-a, -e, 0, a, e, 0.10, "tole", sans="z- z+", teinte=FER)
            for x, r in ((-a, -90), (a, 90)):
                with k.pose(x, 0, 0, r):
                    k.face((-e, 0, 0), X, Z, 2 * e, h - 0.08, "tole" if service else "noyer", teinte=FER if service else VERNIS)


def malles():
    """Bacs bas : des malles cerclées sur les quais, un pupitre dans la salle des billets, des caisses côté service. Le volume est plein."""
    for i, s in enumerate(ici("bac")):
        p, l, w, h = boite(s)
        x, y = (s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2
        with p:
            if y < 6 and l < 1.5:
                # Un pupitre de noyer pour remplir sa fiche.
                for r, a, b in ((0, l, w), (180, l, w), (90, w, l), (-90, w, l)):
                    with k.pose(rot=r):
                        tendu(-a / 2, a / 2, 0.08, h - 0.07, -b / 2, "boiserie", (1.0, 0.98, 0.93))
                        mol(-a / 2, a / 2, 0, 0.10, 0.02, "noyer", y=-b / 2)
                k.pave(-l / 2 - 0.03, -w / 2 - 0.03, h - 0.07, l / 2 + 0.03, w / 2 + 0.03, h, "noyer", teinte=VERNIS)
                continue
            if "dos" in s:
                # Une malle basse et large, une autre debout contre le mur : la forme d'un banc, comme dans les règles.
                with k.pose(rot=s["dos"] * 90 - (0 if s["x1"] - s["x0"] >= s["y1"] - s["y0"] else 90)):
                    for (y0, y1, z0, z1), t in (((-w / 2, w / 2, 0, h * 0.7), (0.55, 0.36, 0.24)), ((0.18 * w, w / 2, h * 0.7, h), (0.36, 0.21, 0.14))):
                        k.pave(-l / 2, y0, z0, l / 2, y1, z1 - 0.006, "noyer", sans="z-", teinte=t)
                        for u in (-l * 0.31, l * 0.31):
                            k.pave(u - 0.035, y0 - 0.010, z0, u + 0.035, y1 + 0.010, z1, "lattes", sans="z-", teinte=(0.7, 0.62, 0.55))
                        with k.avec(detail=True):
                            for u in (-l / 2, l / 2):
                                for v in (y0, y1):
                                    k.pave(u - 0.03, v - 0.03, z1 - 0.07, u + 0.03, v + 0.03, z1 + 0.002, bande="mat", sans="z-")
                continue
            z = 0.0
            for j, (part, rentre) in enumerate(((0.56, 0.0), (0.44, 0.035))):
                hh = h * part
                a, b = l / 2 - rentre, w / 2 - rentre * 0.6
                t = [(0.55, 0.36, 0.24), (0.34, 0.20, 0.13), (0.62, 0.50, 0.34)][(i + j) % 3]
                k.pave(-a, -b, z, a, b, z + hh - 0.006, "tole" if y > 25 else "noyer", sans="z-", teinte=(0.34, 0.27, 0.17) if y > 25 else t)
                with k.avec(detail=j == 1):
                    for u in (-a * 0.62, a * 0.62):
                        k.pave(u - 0.035, -b - 0.010, z, u + 0.035, b + 0.010, z + hh, "lattes", sans="z-", teinte=(0.7, 0.62, 0.55))
                with k.avec(detail=True):
                    for u in (-a, a):
                        for v in (-b, b):
                            k.pave(u - 0.03, v - 0.03, z + hh - 0.07, u + 0.03, v + 0.03, z + hh + 0.002, bande="mat", sans="z-")
                z += hh


def casiers():
    for s in ici("caisson"):
        p, l, w, h = boite(s)
        with p:
            if h < 1.4:
                # L'établi : tiroirs de tôle, plateau de bois.
                k.pave(-l / 2 - 0.02, -w / 2 - 0.02, h - 0.08, l / 2 + 0.02, w / 2 + 0.02, h, "noyer", pas=1.5, teinte=(0.55, 0.45, 0.36))
                h -= 0.08
            else:
                k.pave(-l / 2 - 0.015, -w / 2 - 0.015, h - 0.05, l / 2 + 0.015, w / 2 + 0.015, h, "tole", teinte=FER)
                h -= 0.05
            for r, a, b in ((0, l, w), (180, l, w), (90, w, l), (-90, w, l)):
                with k.pose(rot=r):
                    n = max(1, round(a / 0.62))
                    q = a / n
                    k.face((-a / 2, -b / 2, 0), X, Z, a, h, "tole", (0.2, 0.2), teinte=FER)
                    for j in range(n):
                        etages = 3 if h < 1.3 else 1
                        for m in range(etages):
                            z0, z1 = 0.08 + (h - 0.12) * m / etages, 0.08 + (h - 0.12) * (m + 1) / etages - 0.02
                            tendu(-a / 2 + j * q + 0.012, -a / 2 + (j + 1) * q - 0.012, z0, z1, -b / 2 - 0.012, "tole", (0.36, 0.28, 0.17), w=0.6)
                            if a > 1:
                                k.pave(-a / 2 + (j + 0.5) * q - 0.05, -b / 2 - 0.035, (z0 + z1) / 2 - 0.01, -a / 2 + (j + 0.5) * q + 0.05, -b / 2 - 0.012, (z0 + z1) / 2 + 0.01, bande="mat", sans="y+")


def cabines():
    """Le photomaton : une armoire de noyer, un rideau plissé, un bandeau d'émail."""
    for i, s in enumerate(ici("cabine")):
        p, l, w, h = boite(s)
        with p:
            for r, a, b in ((0, l, w), (180, l, w), (90, w, l), (-90, w, l)):
                with k.pose(rot=r):
                    if a == l:
                        tendu(-a / 2, -a / 2 + 0.72, 0.10, h - 0.36, -b / 2, "boiserie", VERNIS)
                        k.face((-a / 2 + 0.72, -b / 2 + 0.05, 0.10), X, Z, a - 0.72, h - 0.46, "noyer", teinte=(0.10, 0.08, 0.07))
                        n = 13
                        u = np.linspace(-a / 2 + 0.74, a / 2 - 0.05, n)
                        P_ = np.array([np.stack([u, -b / 2 + 0.012 + 0.016 * np.cos(np.arange(n) * math.pi), np.full(n, z)], 1) for z in (h - 0.38, 0.55)])
                        k.nappe(P_, np.array([[(q * 0.6, t) for q in u] for t in (0, 1.1)]), "ivoire", teinte=(0.30, 0.055, 0.045))
                    else:
                        tendu(-a / 2, a / 2, 0.10, h - 0.36, -b / 2, "boiserie", VERNIS)
                    k.face((-a / 2, -b / 2 - 0.012, h - 0.34), X, Z, a, 0.24, "ivoire", (0.2, 0.3), teinte=CREME)
                    mol(-a / 2, a / 2, h - 0.38, h - 0.34, 0.03, "noyer", y=-b / 2)
                    mol(-a / 2 - 0.02, a / 2 + 0.02, h - 0.10, h - 0.02, 0.045, "noyer", y=-b / 2)
                    mol(-a / 2, a / 2, 0, 0.10, 0.02, y=-b / 2)
            k.face((-l / 2, -w / 2, h - 0.02), X, Y, l, w, "tole", teinte=GRIS)


def kiosques():
    """PRESSE et CAFÉ : des boiseries, un comptoir, des glaces noires au-dessus, un toit à corniche. Les marchandises viennent du jeu."""
    for s, t in zip(ici("kiosque"), (ROUGE, OCRE)):
        p, l, w, h = boite(s)
        with p:
            for r, a, b in ((0, l, w), (180, l, w), (90, w, l), (-90, w, l)):
                with k.pose(rot=r):
                    n = max(2, round(a / 0.85))
                    q = a / n
                    for j in range(n):
                        x = -a / 2 + j * q
                        tendu(x, x + q, 0.12, 0.92, -b / 2, "boiserie", (1.0, 0.98, 0.93))
                        k.face((x, -b / 2 + 0.05, 0.98), X, Z, q, 1.0, "ivoire", (x, 0.3), teinte=ENCRE)
                        k.pave(x, -b / 2 + 0.01, 1.62, x + q, -b / 2 + 0.05, 1.66, "noyer", sans="y+ x- x+", teinte=VERNIS)
                    for j in range(n + 1):
                        x = np.clip(-a / 2 + j * q, -a / 2 + 0.04, a / 2 - 0.04)
                        k.pave(x - 0.04, -b / 2 - 0.005, 0.98, x + 0.04, -b / 2 + 0.05, 1.98, "noyer", sans="y+ z- z+", teinte=VERNIS)
                    mol(-a / 2, a / 2, 0, 0.12, 0.03, y=-b / 2)
                    mol(-a / 2 - 0.04, a / 2 + 0.04, 0.92, 0.98, 0.09, "noyer", y=-b / 2)
                    k.face((-a / 2, -b / 2 + 0.05, 0.98), X, -Y, a, -0.05 + 0.10, "noyer") if False else None
                    m = max(1, round(a / 1.2))
                    for j in range(m):
                        tendu(-a / 2 + j * a / m, -a / 2 + (j + 1) * a / m, 1.98, 2.18, -b / 2 - 0.004, "tole", t, h=0.45)
                    mol(-a / 2, a / 2, 1.96, 2.0, 0.03, y=-b / 2, feuille="noyer")
                    mol(-a / 2 - 0.22, a / 2 + 0.22, h - 0.32, h - 0.10, 0.06, "noyer", y=-b / 2 - 0.16)
            # L'avancée du toit, celle des règles.
            k.pave(-l / 2 - 0.20, -w / 2 - 0.20, h - 0.31, l / 2 + 0.20, w / 2 + 0.20, h - 0.10, "tole", teinte=GRIS)
            k.pave(-l / 2, -w / 2, h - 0.10, l / 2, w / 2, h, "tole", sans="z-", teinte=GRIS)


def portillons():
    """Les portillons : un coffre de tôle rouge, un couvercle de laiton. Deux moitiés voisines n'en font qu'un."""
    S = sorted(ici("portique"), key=lambda s: s["x0"])
    fait = []
    for s in S:
        if fait and abs(fait[-1][1] - s["x0"]) < 0.02:
            fait[-1][1] = s["x1"]
        else:
            fait.append([s["x0"], s["x1"], s["y0"], s["y1"], s["z0"], s["z1"]])
    for x0, x1, y0, y1, z0, z1 in fait:
        with k.pose((x0 + x1) / 2, (y0 + y1) / 2, z0):
            w, l, h = (x1 - x0) / 2, (y1 - y0) / 2, z1 - z0
            k.pave(-w - 0.012, -l - 0.012, 0.0, w + 0.012, l + 0.012, 0.10, "gres", sans="z- z+")
            k.pave(-w - 0.006, -l - 0.006, 0.10, w + 0.006, l + 0.006, h - 0.05, "tole", sans="z- z+", teinte=ROUGE)
            k.pave(-w - 0.012, -l - 0.012, h - 0.05, w + 0.012, l + 0.012, h, bande="mat")
            for r in (0, 180):
                with k.pose(rot=r):
                    # La fente du billet, et sa plaque.
                    k.pave(-min(w, 0.09), -l - 0.012, h - 0.30, min(w, 0.09), -l + 0.01, h - 0.12, bande="poli", sans="y+")
                    k.face((-0.05, -l - 0.014, h - 0.22), X, Z, 0.10, 0.012, "ivoire", teinte=ENCRE)


def battants():
    """Les demi-battants des portillons, un par montant, tels que les règles les arrêtent."""
    for i, s in enumerate(ici("portique")):
        w = (s["x1"] - s["x0"]) / 2
        with k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2, s["z0"]):
            a, b = (-0.37, -w) if i % 2 else (w, 0.37)
            k.pave(a, -0.10, 0.32, b, -0.06, 0.82, "tole", sans="z- z+", teinte=CREME)
            for z in (0.30, 0.81):
                k.pave(a, -0.12, z, b, -0.04, z + 0.03, bande="mat")
            bord = a if i % 2 else b - 0.025
            k.pave(bord, -0.12, 0.30, bord + 0.025, -0.04, 0.84, bande="mat", sans="z- z+")


# --- La rame --------------------------------------------------------------------------------------------------
#: Une voiture, comme `train()` : ses flancs, en (bord, gauche de la baie, droite, bord), depuis son milieu.
FLANCS = [tuple(v - 8 for v in q) for q in ((0.15, 0.75, 2.4, 2.95), (4.65, 5.2, 6.6, 7.15), (8.85, 9.4, 10.8, 11.35), (13.05, 13.6, 15.25, 15.85))]
VIDE = [(FLANCS[i][3], FLANCS[i + 1][0]) for i in range(3)]


def flanc():
    """Un côté, vu du quai : bas de caisse rouge, ceinture de laiton, baies de bois verni, bandeau crème."""
    y = -1.30
    for a, g, d, b in FLANCS:
        n = 2
        w = (b - a) / n
        for i in range(n):
            tendu(a + i * w, a + (i + 1) * w, P, P + 0.75, y, "tole", ROUGE)
        mol(a, b, P + 0.75, P + 0.79, 0.018, "moulures", y=y) if False else k.baguette(a, b, P + 0.75, P + 0.79, 0.018, y=y, bande="poli")
        for u, v in ((a, g), (d, b)):
            tendu(u, v, P + 0.79, P + 2.15, y, "tole", ROUGE, w=0.55)
            # Son dos, dedans, et le jour de la baie.
            k.face((v, -1.20, P + 0.92), -X, Z, v - u, 1.23, "noyer", (u, 0.2), teinte=VERNIS, couche=True)
        k.face((g, y, P + 1.95), X, Z, d - g, 0.20, "tole", (0.2, 0.3), teinte=ROUGE)
        k.face((d, -1.20, P + 1.95), -X, Z, d - g, 0.20, "noyer", teinte=VERNIS)
        # Le cadre de la baie, une imposte, un meneau, une barre.
        for x in (g, d - 0.06):
            k.pave(x, y - 0.012, P + 0.79, x + 0.06, -1.19, P + 1.95, "noyer", sans="z- z+", teinte=VERNIS)
        for z in (P + 0.79, P + 1.89):
            k.pave(g, y - 0.012, z, d, -1.19, z + 0.06, "noyer", sans="x- x+", teinte=VERNIS)
        k.pave((g + d) / 2 - 0.025, y + 0.01, P + 0.85, (g + d) / 2 + 0.025, y + 0.06, P + 1.89, "noyer", sans="z- z+", teinte=VERNIS)
        k.pave(g + 0.06, y + 0.015, P + 1.58, d - 0.06, y + 0.05, P + 1.62, "noyer", sans="x- x+", teinte=VERNIS)
        with k.avec(detail=True):
            k.tube([(g + 0.06, y + 0.04, P + 1.05), (d - 0.06, y + 0.04, P + 1.05)], 0.010, 5)
    for a, b in VIDE:
        k.pave(a, y - 0.03, P - 0.03, b, y + 0.12, P + 0.012, bande="mat", sans="y+ z-")
        k.pave(a, y, P + 2.15, b, -1.20, P + 2.16, "tole", sans="y- y+ z+", teinte=ROUGE)
        for x, s in ((a, 1), (b, -1)):
            # Le chant de la paroi, le vantail rentré dans son logement et sa poignée.
            k.face((x, *((-1.20, P) if s < 0 else (y, P))), Y * (-1 if s < 0 else 1), Z, 0.10, 2.15, "tole", (0.3, 0.1), teinte=ROUGE)
            k.pave(*sorted((x, x + s * 0.05))[:1], y + 0.03, P, sorted((x, x + s * 0.05))[1], y + 0.07, P + 2.12, "noyer", sans="z- z+", teinte=VERNIS)
            with k.avec(detail=True):
                k.tube([(x - s * 0.10, y, P + 0.95), (x - s * 0.10, y - 0.05, P + 1.00), (x - s * 0.10, y - 0.05, P + 1.45), (x - s * 0.10, y, P + 1.50)], 0.013, 6)
    m = 12
    w = 15.7 / m
    for i in range(m):
        tendu(-7.85 + i * w, -7.85 + (i + 1) * w, P + 2.15, P + 2.50, y - 0.002, "tole", CREME, h=0.45)
    # Les angles : la tôle rejoint les bouts.
    for x in (-7.96, 7.85):
        tendu(x, x + 0.11, P - 0.28, P + 2.15, y, "tole", ROUGE, w=0.11)
        tendu(x, x + 0.11, P + 2.15, P + 2.50, y - 0.002, "tole", CREME, w=0.11, h=0.45)
    k.baguette(-7.96, 7.96, P + 2.13, P + 2.16, 0.022, y=y, bande="poli")
    k.baguette(-7.96, 7.96, P + 2.50, P + 2.56, 0.050, y=y, bande="mat")
    # Bas de caisse et bogies.
    k.face((-7.98, y + 0.02, P - 0.28), X, Z, 15.94, 0.28, "tole", teinte=(0.10, 0.09, 0.09), pas=2)
    for x in (-5.6, 5.6):
        k.pave(x - 1.15, y + 0.12, 0.42, x + 1.15, y + 0.30, 0.80, "tole", teinte=(0.08, 0.08, 0.08))
        for d in (-0.82, 0.82):
            with k.pose(x + d, y + 0.30, 0.50, penche=(90, 0)):
                k.tour([(0, 0.03), (0.12, 0.03), (0.30, 0.01), (0.34, 0.03), (0.34, -0.10)][::-1], 14, "tole", teinte=(0.22, 0.20, 0.19))


def caisse():
    for s in (0, 180):
        with k.pose(rot=s):
            flanc()
    a = np.linspace(0, math.pi, 11)
    xs = np.linspace(-7.96, 7.94, 8)
    k.nappe(np.array([[(x, -1.36 * math.cos(t), P + 2.54 + 0.36 * math.sin(t) ** 0.8) for x in xs] for t in a]), np.array([[(x, 0.24 * i) for x in xs] for i in range(11)]), "tole", teinte=GRIS)
    with k.avec(detail=True):
        for x in np.arange(-5.6, 5.7, 2.8):
            with k.pose(x, 0, P + 2.88):
                k.tour([(0.12, 0), (0.12, 0.05), (0.19, 0.07), (0.17, 0.12), (0, 0.15)], 10, "tole", teinte=GRIS)
    k.face((-7.45, -1.2, P), X, Y, 14.9, 2.4, "lattes", pas=1.5, teinte=(0.42, 0.38, 0.36))
    k.face((-7.45, 1.2, P + 2.33), X, -Y, 14.9, 2.4, "tole", pas=1.5, teinte=CREME)
    for s in (0, 180):
        with k.pose(rot=s):
            k.face((7.45, -1.19, P + 2.15), -X, Z, 14.9, 0.18, "tole", (0, 0.3), pas=1.5, teinte=CREME)
    for x in np.arange(-6.25, 7, 2.5):
        k.pave(x - 0.03, -1.2, P + 2.27, x + 0.03, 1.2, P + 2.33, "noyer", sans="z+ y- y+", teinte=VERNIS)
    # Les globes : ils luisent tant que la lampe des règles la plus proche brûle.
    for x in np.arange(-6.25, 6.3, 2.5):
        with k.pose(x + 0.625, 0, P + 2.33):
            k.tour([(0.085, -0.05), (0.095, -0.02), (0.095, 0)], 12, bande="poli")
            with k.avec(lueur=1.0):
                k.tour([(0, -0.19), (0.05, -0.18), (0.09, -0.135), (0.095, -0.09), (0.080, -0.04)], 12, "ivoire", teinte=(1.0, 0.80, 0.52))


def dedans():
    """Boiseries sous les baies, banquettes de lattes cintrées, barres et poignées."""
    c = np.array([(-0.74, 0.0), (-0.74, 0.40), (-0.735, 0.445), (-0.95, 0.435), (-1.08, 0.46), (-1.135, 0.70), (-1.165, 0.90)])
    q = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    for s in (0, 180):
        with k.pose(rot=s):
            for a, g, d, b in FLANCS:
                w = (b - a) / 2
                for i in range(2):
                    k.mail([(b - i * w, -1.19, P), (b - (i + 1) * w, -1.19, P), (b - (i + 1) * w, -1.19, P + 0.92), (b - i * w, -1.19, P + 0.92)], np.broadcast_to((0, 1, 0), (4, 3)), [(0, 0), (1.2, 0), (1.2, 0.9), (0, 0.9)], "boiserie", [(0, 1, 2), (0, 2, 3)], BLANC)
                u0, u1 = max(a + 0.14, -7.40), min(b - 0.14, 7.40)
                k.nappe(np.array([[(x, y, P + z) for x in (u1, u0)] for y, z in c]), np.array([[(x, t) for x in (u1, u0)] for t in q]), "lattes")
                for x, n in ((u0, -1), (u1, 1)):
                    pts = [(x, y, P + z) for y, z in [(-1.19, 0.0), *c, (-1.19, 0.90)]]
                    tri = [(0, i, i + 1) for i in range(1, len(pts) - 1)]
                    k.mail(pts, np.broadcast_to((n, 0, 0), (len(pts), 3)), [(p[1], p[2]) for p in pts], "noyer", tri if n > 0 else [t[::-1] for t in tri], VERNIS)
                # Un filet à bagages.
                with k.avec(detail=True):
                    for e, z in ((0.04, 1.99), (0.16, 1.98), (0.28, 2.02)):
                        k.tube([(u0, -1.19 + e, P + z), (u1, -1.19 + e, P + z)], 0.008, 4)
            for x in (-5.10, -3.30, -0.90, 0.90, 3.30, 5.10):
                k.tube([(x, -0.72, P), (x, -0.72, P + 2.32)], 0.017, 6)
            k.tube([(-7.3, -0.72, P + 2.10), (7.3, -0.72, P + 2.10)], 0.014, 6)
            with k.avec(detail=True):
                for x in np.arange(-6.8, 7.0, 0.85):
                    if any(abs(x - p) < 0.2 for p in (-5.10, -3.30, -0.90, 0.90, 3.30, 5.10)):
                        continue
                    k.pave(x - 0.012, -0.726, P + 1.88, x + 0.012, -0.714, P + 2.10, "noyer", sans="z- z+", teinte=(0.5, 0.36, 0.28))
                    k.tube([(x, -0.72 + 0.055 * math.cos(t), P + 1.83 + 0.055 * math.sin(t)) for t in np.linspace(0, math.tau, 9)], 0.009, 4, "ivoire", None, teinte=(0.9, 0.75, 0.55))


def bouts():
    """Tôle rouge, trois glaces noires, deux phares cerclés de laiton. Les bouts sont pleins : on n'y voit pas au travers, et rien ne luit s'il fait noir."""
    for s in (0, 180):
        with k.pose(rot=s), k.pose(7.96, 0, 0, 90):
            for x0, x1 in ((-1.30, -0.45), (-0.45, 0.45), (0.45, 1.30)):
                tendu(x0, x1, P - 0.28, P + 0.95, 0, "tole", ROUGE)
                for a in (x0, x1 - 0.08):
                    k.pave(a, -0.012, P + 0.95, a + 0.08, 0.03, P + 2.0, "noyer", sans="z- z+ y+", teinte=VERNIS)
                k.pave(x0, -0.012, P + 1.94, x1, 0.03, P + 2.02, "noyer", sans="x- x+ y+", teinte=VERNIS)
                k.face((x0, 0.02, P + 0.95), X, Z, x1 - x0, 1.0, "ivoire", (0.4, 0.2), teinte=ENCRE)
                tendu(x0, x1, P + 2.0, P + 2.56, -0.002, "tole", CREME, h=0.6)
            k.baguette(-1.30, 1.30, P + 0.93, P + 0.97, 0.02, bande="poli")
            # Le tympan du toit.
            a = np.linspace(0, math.pi, 11)
            pts = [(0, 0, P + 2.54), *[(1.36 * math.cos(t), 0, P + 2.54 + 0.36 * math.sin(t) ** 0.8) for t in a]]
            k.mail(pts, np.broadcast_to((0, -1, 0), (len(pts), 3)), [(p[0], p[2]) for p in pts], "tole", [(0, i, i + 1) for i in range(1, len(pts) - 1)], GRIS)
            for x in (-0.86, 0.86):
                with k.pose(x, 0, P + 0.42, penche=(90, 0)):
                    k.tour([(0.16, 0), (0.17, 0.05), (0.15, 0.09), (0.13, 0.08)], 14, bande="poli")
                    with k.avec(lueur=1.0):
                        k.tour([(0.135, 0.075), (0, 0.095)], 12, "ivoire", teinte=(1.0, 0.86, 0.62))
            # Dedans, la cloison du poste de conduite.
            with k.pose(0, 0.51, 0, 180):
                for x0, x1 in ((-1.2, -0.4), (-0.4, 0.4), (0.4, 1.2)):
                    tendu(x0, x1, P, P + 0.92, 0, "boiserie", (1.0, 0.98, 0.93))
                    k.face((x0, 0, P + 0.92), X, Z, x1 - x0, 1.41, "noyer", (x0, 0), teinte=VERNIS, couche=True)
                    k.face((x0 + 0.10, -0.006, P + 1.02), X, Z, x1 - x0 - 0.20, 0.85, "ivoire", (0.3, 0.6), teinte=ENCRE)


# --- Assemblage ---------------------------------------------------------------------------------------------
STATION = [maconnerie, voute, piliers, escaliers, rampes, passerelle, voie, enseignes, portes, murs, lambda: panneaux(ici("panneau")), malles, casiers, cabines, kiosques, portillons, battants]
RAME = [caisse, dedans, bouts]


def batit(pieces):
    for q in (k.p, k.n, k.uv, k.lay, k.col, k.eff, k.tri, k.fin):
        q.clear()
    k.nb = 0
    K.PESE.clear()
    for f in pieces:
        d = len(k.fin)
        f()
        K.PESE.append((f.__name__ if f.__name__ != "<lambda>" else "panneaux", d, len(k.fin)))


def station():
    batit(STATION)
    avant = sum(map(len, k.fin))
    panneaux([s for s in PLAN.tout["grande"] if s["look"] == "panneau"])
    m = k.reuni()
    c = m["p"][m["tri"]].mean(1)
    # Morceaux : 0 la station, 1 ce qui cache la vue d'en haut, 2 ce que la grande zone a en plus.
    s = ((c[:, 2] > 5.9) & (np.abs(c[:, 2] - np.array([haut(y) for y in c[:, 1]])) < 0.25) | (c[:, 1] > 25.3) & (c[:, 2] > 4.55) & (c[:, 2] < 4.85)) * 1
    s[avant:] = 2
    m["secteurs"] = s
    return m


def cuit(m, sol):
    """Les creux, par sommet."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device, s.cycles.samples = "CYCLES", "CPU", 32
    s.world = bpy.data.worlds.new("w")
    s.world.light_settings.distance = sol
    me = bpy.data.meshes.new("metro")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    me.normals_split_custom_set_from_vertices(m["n"].tolist())
    me.materials.append(bpy.data.materials.new("m"))
    o = bpy.data.objects.new("metro", me)
    s.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    me.color_attributes.active_color = me.color_attributes.new("creux", "FLOAT_COLOR", "POINT")
    t = time.time()
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    b = np.empty(len(me.vertices) * 4, np.float32)
    me.color_attributes["creux"].data.foreach_get("color", b)
    print(f"creux : {time.time() - t:.0f} s", flush=True)
    return b.reshape(-1, 4)[:, 0].astype(float)


if __name__ == "__main__":
    for nom, f, portee in (("metro", station, 0.9), ("rame", lambda: (batit(RAME), k.reuni())[1], 0.6)):
        t = time.time()
        m = f()
        print(f"{nom}, assemblé en {time.time() - t:.1f} s : {len(m['p'])} sommets, {len(m['tri'])} triangles, {int((~m['fin']).sum())} au cran bas")
        print("  " + ", ".join(f"{q} {a}/{b}" for q, (a, b) in sorted(K.poids().items(), key=lambda x: -x[1][0])))
        if nom == "metro":
            maquette.demande(opt, m, "/atelier/images/metro.json")
        if "--poids" in opt:
            continue
        c = np.ones(len(m["p"])) if "--sans-cuisson" in opt else cuit(m, portee)
        Path("/atelier/models/metro").mkdir(exist_ok=True)
        K.ecrit(m, c, np.zeros((len(m["p"]), 3)), np.zeros(len(m["p"])), Path(f"/atelier/models/metro/{nom}.glb"), entier=True, secteurs=m.get("secteurs"))
