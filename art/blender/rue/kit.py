"""
La rue, bâtie d'un coup sur les volumes de packages/shared/src/games/theheist/maps.ts : sols, HÔTEL, galerie, quatre boutiques, façades, toits, murs,
palissades et jardinières. Rien ici n'arrête personne. Aucune lumière cuite : seuls les creux le sont, les lampes sont celles du jeu.

    sh art/blender/rue.sh kit [--poids] [--sans-cuisson]
Écrit /atelier/models/rue/rue.glb. Feuilles : matieres.py. `noyer` y est un chêne clair, `ivoire` sert de plâtre et de pierre polie.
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

INFOS = json.loads(Path("/atelier/images/rue.json").read_text())
# Sur place : la fabrique et le rangement partagent ces deux tables avec la salle.
outils.FEUILLES[:] = list(INFOS)
outils.COTES.clear()
outils.COTES.update({f: tuple(i["cote"]) for f, i in INFOS.items()})
import kit as K  # noqa: E402
from outils import X, Y, Z  # noqa: E402
import maquette  # noqa: E402
from plan import Plan, batit_neuf, encadre  # noqa: E402

k = K.k
#: Le modèle montre la grande zone ; la petite ajoute ses bouchons (`bouchons_murs`, `bouchons_toits`).
PLAN = K.PLAN = Plan(("grande",))
opt = K.opt

# --- Teintes ------------------------------------------------------------------------------------------------
#: Une couleur de devanture par commerce : on s'y repère de loin. Ni vert, ni turquoise.
LIE, HAVANE, CREME, ARDOISE, OCRE = (0.27, 0.075, 0.065), (0.34, 0.17, 0.075), (0.74, 0.62, 0.42), (0.10, 0.135, 0.19), (0.52, 0.33, 0.14)
PLATRE, BLANC_CASSE, FER = (0.92, 0.87, 0.78), (0.70, 0.66, 0.58), (0.055, 0.055, 0.062)
BLEU_GRIS = (0.20, 0.25, 0.32)


def peint(o, du, dv, lu, lv, t, uv=(0.3, 0.3), pas=0):
    """Bois peint uni."""
    k.face(o, du, dv, lu, lv, "devanture", uv, pas, teinte=t)


def panneau(x0, x1, z0, z1, y, t):
    """Un panneau de menuiserie, étiré pour tomber juste. Il regarde -y."""
    p = np.array([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)])
    k.mail(p, np.broadcast_to((0, -1, 0), (4, 3)), [(0, 0), (1.2, 0), (1.2, 0.9), (0, 0.9)], "devanture", [(0, 1, 2), (0, 2, 3)], t)


def lambris(x0, x1, z0, z1, y, t, large=1.1):
    n, w = K.travees(x1 - x0, large)
    for i in range(n):
        panneau(x0 + i * w, x0 + (i + 1) * w, z0, z1, y, t)


def mol(x0, x1, z0, z1, out, t, feuille="devanture", y=0.0, bouts=True):
    k.baguette(x0, x1, z0, z1, out, y=y, feuille=feuille, dessus=feuille, bouts=bouts, teinte=t)


def pose_mur(cote, x0, y0, x1, y1):
    """Pose et longueur d'un mur vu de l'extérieur (s, n, o, e) d'un rectangle, et le passage d'une abscisse de la map à la sienne."""
    return {"s": (k.pose(x0, y0, 0, 0), x1 - x0, lambda a, b: (a - x0, b - x0)), "n": (k.pose(x1, y1, 0, 180), x1 - x0, lambda a, b: (x1 - b, x1 - a)),
            "o": (k.pose(x0, y1, 0, -90), y1 - y0, lambda a, b: (y1 - b, y1 - a)), "e": (k.pose(x1, y0, 0, 90), y1 - y0, lambda a, b: (a - y0, b - y0))}[cote]


def pose_dedans(cote, x0, y0, x1, y1):
    """Le même, vu de l'intérieur."""
    return {"n": (k.pose(x0, y1, 0, 0), x1 - x0, lambda a, b: (a - x0, b - x0)), "s": (k.pose(x1, y0, 0, 180), x1 - x0, lambda a, b: (x1 - b, x1 - a)),
            "o": (k.pose(x0, y0, 0, 90), y1 - y0, lambda a, b: (a - y0, b - y0)), "e": (k.pose(x1, y1, 0, -90), y1 - y0, lambda a, b: (y1 - b, y1 - a))}[cote]


def pan(x0, x1, z0, z1, trous, feuille, t, y=0.0, pas=1.5, uv0=0.0):
    """Un pan de mur percé : trous (x0, x1, bas, haut)."""
    bas = sorted({z0, z1} | {z for _, _, a, b in trous for z in (a, b) if z0 < z < z1})
    for a, b in zip(bas, bas[1:]):
        m = (a + b) / 2
        for p, q in K.vides(x0, x1, [(u, v) for u, v, c, d in trous if c < m < d]):
            k.face((p, y, a), X, Z, q - p, b - a, feuille, (p + uv0, a), pas=pas, teinte=t)


def tableau(p, q, z0, z1, e, feuille, t, bas=False):
    """L'épaisseur d'une ouverture : deux joues, un linteau, au besoin un appui."""
    k.face((p, 0, z0), Y, Z, e, z1 - z0, feuille, (0, z0), teinte=t)
    k.face((q, e, z0), -Y, Z, e, z1 - z0, feuille, (0.4, z0), teinte=t)
    k.face((p, e, z1), X, -Y, q - p, e, feuille, (p, 0), teinte=t)
    if bas:
        k.face((p, 0, z0), X, Y, q - p, e, feuille, (p, 0), teinte=t)


# --- Sols ---------------------------------------------------------------------------------------------------
def sols():
    P = dict(pas=4.0)
    # La chaussée, plus sombre au caniveau ; deux trottoirs de granit, à fleur : les règles sont plates.
    # Un sol sombre éteint les lampes : éclairé, il doit se voir clair (`lumiere.ts --sols`).
    k.face((0.6, 5.45, 0.003), X, Y, 46.8, 5.95, "pave", (0, 0), teinte=(1.98, 1.95, 1.90), **P)
    for y0, y1 in ((4.0, 5.2), (11.65, 13.0)):
        k.face((0.6, y0, 0.004), X, Y, 46.8, y1 - y0, "pierre", (0, y0), teinte=(0.92, 0.92, 0.95), **P)
    for y in (5.2, 11.4):
        k.face((0.6, y, 0.004), X, Y, 46.8, 0.25, "ivoire", (0, y), teinte=(0.50, 0.50, 0.51), **P)
    for y in (5.43, 11.38):
        k.face((0.6, y, 0.006), X, Y, 46.8, 0.03, "ivoire", teinte=(0.03, 0.03, 0.035), **P)
    # Passages, ruelle et cour : mêmes pavés, gras et sans trottoir.
    for x0, y0, x1, y1, t in ((0.6, 13, 3, 23, 0.72), (12, 13, 14.5, 23, 0.72), (23, 13, 25.5, 23, 0.72), (34, 13, 36, 23, 0.72), (45, 13, 47.4, 23, 0.72), (0.6, 23, 47.4, 27.5, 0.66), (0.6, 27.5, 47.4, 33.4, 0.55)):
        k.face((x0, y0, 0.003), X, Y, x1 - x0, y1 - y0, "pave", (x0, y0), teinte=(t * 2.5, t * 2.42, t * 2.35), **P)
    # Une rigole au milieu de la ruelle.
    k.face((0.6, 25.15, 0.006), X, Y, 46.8, 0.22, "ivoire", (0, 0), teinte=(0.16, 0.16, 0.17), **P)
    # La galerie : grandes dalles, une bordure.
    k.face((14.0, 1.8, 0.004), X, Y, 20.0, 2.2, "carreaux", (0, 0), teinte=(0.95, 0.92, 0.89), pas=2.0)
    k.face((14.0, 3.42, 0.006), X, Y, 20.0, 0.58, "pierre", (0, 0), teinte=(0.92, 0.90, 0.87), pas=4.0)


# --- L'HÔTEL ------------------------------------------------------------------------------------------------
H0 = 3.3
BOIS_HOTEL = (1.0, 0.95, 0.88)


def mur_hotel(l, trous, z1=H0):
    """Chêne clair à hauteur de hanche, papier rayé crème et ardoise, corniche de plâtre."""
    haut = [(p - 0.13, q + 0.13) for p, q, _ in trous]
    for x0, x1 in K.vides(0, l, haut):
        mol(x0, x1, 0, 0.14, 0.022, None, "noyer")
        n, w = K.travees(x1 - x0, 0.85)
        k.face((x0, -0.008, 0.14), X, Z, x1 - x0, 0.84, "noyer", (x0, 0.2), pas=1.7, teinte=(0.92, 0.88, 0.82))
        for i in range(n):
            a, b = x0 + i * w + 0.07, x0 + (i + 1) * w - 0.07
            with k.avec(detail=True):
                for z in (0.22, 0.86):
                    mol(a, b, z, z + 0.03, 0.020, None, "noyer", bouts=False)
                for u in (a, b - 0.03):
                    mol(u, u + 0.03, 0.25, 0.86, 0.020, None, "noyer", bouts=False)
        mol(x0, x1, 0.98, 1.04, 0.034, None, "noyer")
        k.face((x0, -0.006, 1.04), X, Z, x1 - x0, 1.60, "papier", (x0, 0.0), pas=1.6)
        mol(x0, x1, 2.64, 2.69, 0.024, None, "noyer")
        k.face((x0, -0.004, 2.69), X, Z, x1 - x0, 0.41, "ivoire", (x0, 0.4), pas=1.6, teinte=PLATRE)
    for p, q, z in trous:
        for u in (p - 0.13, q):
            mol(u, u + 0.13, 0, z, 0.045, None, "noyer")
        mol(p - 0.16, q + 0.16, z, z + 0.15, 0.055, None, "noyer")
        mol(p - 0.18, q + 0.18, z + 0.15, z + 0.19, 0.080, None, "noyer")
        k.face((p - 0.13, -0.004, z + 0.19), X, Z, q - p + 0.26, 3.10 - z - 0.19, "ivoire", (p, 0.4), teinte=PLATRE)
        k.face((p, 0, 0), Y, Z, 0.30, z, "noyer", couche=True)
        k.face((q, 0.30, 0), -Y, Z, 0.30, z, "noyer", couche=True)
        k.face((p, 0.30, z), X, -Y, q - p, 0.30, "noyer")
    for z0, z, e in ((3.06, 3.12, 0.035), (3.12, 3.21, 0.080), (3.21, z1 - 0.004, 0.135)):
        mol(0, l, z0, z, e, PLATRE, "ivoire", bouts=False)


def rosace(x, y, r):
    with k.pose(x, y, H0 - 0.004):
        k.tour([(r, 0), (r * 0.94, -0.024), (r * 0.76, -0.02), (r * 0.70, -0.050), (r * 0.58, -0.050), (r * 0.52, -0.028), (r * 0.20, -0.018), (r * 0.16, -0.05), (0, -0.055)], 20, "ivoire", teinte=PLATRE)


def comptoir(x0, y0, x1, y1, corps, dessus, feuille="devanture", h=1.1, joue=None):
    """Un comptoir : plinthe, panneaux, dessus débordant."""
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        a, e = (x1 - x0) / 2, (y1 - y0) / 2
        for s, (u, v) in zip((0, 180, 90, -90), ((a, e), (a, e), (e, a), (e, a))):
            with k.pose(rot=s):
                mol(-u - 0.01, u + 0.01, 0, 0.12, 0.015, (0.10, 0.09, 0.085), y=-v, bouts=False)
                if feuille == "devanture":
                    lambris(-u, u, 0.12, h - 0.10, -v, corps, 0.9)
                else:
                    k.face((-u, -v, 0.12), X, Z, 2 * u, h - 0.22, feuille, (u, 0.12), pas=1.6, teinte=corps)
                mol(-u - 0.02, u + 0.02, h - 0.10, h - 0.05, 0.025, corps, y=-v, bouts=False)
                k.baguette(-u - 0.045, u + 0.045, h - 0.05, h, 0.045, y=-v, feuille=dessus, dessus=dessus, bouts=False, teinte=joue)
        k.face((-a - 0.045, -e - 0.045, h), X, Y, 2 * a + 0.09, 2 * e + 0.09, dessus, (0.1, 0.2), pas=1.6, teinte=joue)


def casier(l, x):
    """Le tableau des clés : soixante cases de chêne, une clé à son crochet dans la plupart, du courrier dans quelques-unes."""
    r = np.random.default_rng(31)
    z0, z1 = 1.22, 2.50
    k.face((x - 1.42, -0.018, z0), X, Z, 2.84, z1 - z0, "noyer", (0.1, 0.4), pas=1.5, teinte=(0.42, 0.40, 0.38))
    for a, b, c, d in ((x - 1.47, x + 1.47, z1, z1 + 0.10), (x - 1.47, x + 1.47, z0 - 0.07, z0)):
        mol(a, b, c, d, 0.13, None, "noyer")
    nx, nz = 12, 5
    w, h = 2.80 / nx, (z1 - z0) / nz
    for i in range(nx + 1):
        k.pave(x - 1.41 + i * w - 0.007, -0.105, z0, x - 1.41 + i * w + 0.007, -0.018, z1, sans="y+ z- z+")
    for j in range(1, nz):
        k.pave(x - 1.41, -0.100, z0 + j * h - 0.007, x + 1.41, -0.018, z0 + j * h + 0.007, sans="y+ x- x+")
    for i in range(nx):
        for j in range(nz):
            u, z, q = x - 1.41 + (i + 0.5) * w, z0 + j * h, r.random()
            if q < 0.62:
                k.pave(u - 0.012, -0.040, z + 0.07, u + 0.012, -0.032, z + 0.17, "moulures", bande="poli", sans="y+ z-")
                with k.avec(detail=True):
                    k.pave(u - 0.022, -0.044, z + 0.02, u + 0.022, -0.030, z + 0.07, "ivoire", sans="y+", teinte=(0.55, 0.10, 0.08) if i % 3 else BLEU_GRIS)
            elif q < 0.85:
                with k.pose(u, -0.075, z + 0.010, 0, (14, 0)):
                    k.pave(-0.075, -0.004, 0, 0.075, 0.004, 0.10 + 0.05 * r.random(), "ivoire", teinte=(1.0, 0.92, 0.75), sans="z- y+")


def radiateur(x, n):
    for i in range(n):
        for y in (-0.055, -0.125):
            k.tube([(x + i * 0.078, y, 0.12), (x + i * 0.078, y, 0.80)], 0.028, 6, "ivoire", None, teinte=(0.62, 0.55, 0.42))
    for z in (0.16, 0.78):
        k.pave(x - 0.05, -0.150, z - 0.045, x + (n - 1) * 0.078 + 0.05, -0.030, z + 0.045, "ivoire", sans="y+", teinte=(0.62, 0.55, 0.42))


def hotel():
    # Deux pièces : la réception à l'ouest de la cloison (9,3 à 9,6), le petit salon à l'est.
    for x0, x1 in ((0.6, 9.3), (9.6, 13.7)):
        k.face((x0, 0.6, 0.004), X, Y, x1 - x0, 2.84, "carreaux", (0, 0), pas=1.6)
        for y in (0.6, 3.24):
            k.face((x0, y, 0.006), X, Y, x1 - x0, 0.20, "pierre", (0, y), pas=2.0, teinte=(0.42, 0.42, 0.44))
        k.face((x0, 3.44, H0 - 0.006), X, -Y, x1 - x0, 2.84, "ivoire", (0, 0), pas=2.0, teinte=PLATRE)
    for x0, x1 in ((0.6, 9.3), (9.6, 13.7)):
        murs = {"n": ("x", 3.72, x0, x1), "s": ("x", 0.3, x0, x1), "o": ("y", x0 - 0.15, 0.6, 3.44), "e": ("y", x1 + 0.15, 0.6, 3.44)}
        for cote, ou in murs.items():
            trous = [(a, b, h) for a, b, _, h in PLAN.passages(*ou, ("hotel", "facade"))]
            p, l, u = pose_dedans(cote, x0, 0.6, x1, 3.44)
            with p:
                mur_hotel(l, [(*u(a, b), z) for a, b, z in trous])
                if cote == "s" and x0 < 1:
                    # Les clés en face du comptoir ; plus loin, un radiateur sous une glace.
                    casier(l, u(6.7, 6.7)[0])
                    a = u(2.6, 2.6)[0]
                    radiateur(a - 0.5, 14)
                    k.face((a - 0.65, -0.030, 1.24), X, Z, 1.3, 1.10, "ivoire", (0.2, 0.2), teinte=(0.10, 0.12, 0.15))
                    for c, d, e, f in ((a - 0.72, a + 0.72, 1.17, 1.24), (a - 0.72, a + 0.72, 2.34, 2.42), (a - 0.72, a - 0.65, 1.24, 2.34), (a + 0.65, a + 0.72, 1.24, 2.34)):
                        mol(c, d, e, f, 0.05, None, "noyer")
    # Les seuils, dans l'épaisseur des murs.
    for x in (2.25, 10.25):
        k.face((x, 3.44, 0.005), X, Y, 1.5, 0.56, "pierre", teinte=(0.5, 0.5, 0.5))
    k.face((9.3, 0.80, 0.005), X, Y, 0.3, 1.2, "noyer")
    k.face((13.7, 1.95, 0.005), X, Y, 0.3, 1.4, "pierre", teinte=(0.5, 0.5, 0.5))
    rosace(6.4, 1.9, 0.5)
    rosace(11.8, 2.0, 0.42)
    comptoir(5.4, 1.9, 8.0, 2.5, (0.98, 0.93, 0.86), "ivoire", "noyer", joue=(0.50, 0.47, 0.44))
    # Sur le comptoir : registre, sonnette, un porte-plume. La lampe et sa lueur viennent du jeu.
    with k.pose(6.2, 2.2, 1.1, 8):
        k.pave(-0.22, -0.15, 0, 0.22, 0.15, 0.022, "ivoire", sans="z-", teinte=(1.0, 0.92, 0.74))
        k.pave(-0.235, -0.165, 0, 0.235, 0.165, 0.008, "devanture", sans="z-", teinte=BLEU_GRIS)
    with k.pose(7.1, 2.3, 1.1):
        k.tour([(0.045, 0), (0.045, 0.012), (0.036, 0.034), (0.010, 0.050), (0, 0.062)], 10, bande="poli")


# --- Fenêtres et façades ------------------------------------------------------------------------------------
def fenetre(a, b, z0, z1, e, bois, genre, barres=2):
    """Une fenêtre dans son tableau : menuiserie, carreau noir ou étoffe tirée. Rien ne luit : le jeu a ses lampes."""
    if genre == "voile":
        # Un voilage droit, plein, à plis réguliers.
        n = 13
        u = np.linspace(0, 1, n)
        P = np.array([np.stack([a + (b - a) * u, e - 0.02 + 0.012 * np.cos(np.arange(n) * math.pi), np.full(n, z)], 1) for z in (z1, z0)])
        k.nappe(P, np.array([[(q * 1.2, t) for q in u] for t in (0, 1.4)]), "ivoire", teinte=(0.80, 0.74, 0.62))
    elif genre == "store":
        # Un store à lames, baissé plus ou moins, un voile dessous.
        zs = z0 + (z1 - z0) * 0.38
        k.face((a, e, z0), X, Z, b - a, zs - z0, "ivoire", teinte=(0.035, 0.045, 0.065))
        k.face((a, e - 0.02, zs), X, Z, b - a, z1 - zs, "planche", (0, 0), couche=True, teinte=(0.95, 0.80, 0.58))
        mol(a, b, zs - 0.03, zs, 0.012, None, "noyer", y=e - 0.02)
    elif genre == "demi":
        # Deux rideaux droits, l'un plus ouvert que l'autre.
        k.face((a, e, z0), X, Z, b - a, z1 - z0, "ivoire", teinte=(0.04, 0.05, 0.075))
        for p, q in ((a, a + (b - a) * 0.36), (b - (b - a) * 0.22, b)):
            u = np.linspace(0, 1, 7)
            P = np.array([np.stack([p + (q - p) * u, e - 0.02 + 0.014 * np.cos(np.arange(7) * math.pi), np.full(7, z)], 1) for z in (z1, z0)])
            k.nappe(P, np.array([[(w * 0.5, t) for w in u] for t in (0, 1.4)]), "ivoire", teinte=(0.62, 0.50, 0.36))
    else:
        k.face((a, e, z0), X, Z, b - a, z1 - z0, "ivoire", (a, z0), teinte=(0.035, 0.045, 0.070))
    f = 0.055
    for u in (a, (a + b) / 2 - f / 2, b - f):
        k.pave(u, e - 0.06, z0, u + f, e - 0.012, z1, "devanture", sans="y+ z- z+", teinte=bois)
    for z in (z0, z1 - f):
        k.pave(a, e - 0.06, z, b, e - 0.012, z + f, "devanture", sans="y+ x- x+", teinte=bois)
    with k.avec(detail=True):
        for i in range(1, barres + 1):
            z = z0 + (z1 - z0) * i / (barres + 1)
            k.pave(a, e - 0.05, z - 0.014, b, e - 0.018, z + 0.014, "devanture", sans="y+ x- x+", teinte=bois)


def volet(a, b, z0, z1, t):
    """Un volet rabattu : deux panneaux à lames, une barre."""
    k.face((a, -0.045, z0), X, Z, b - a, z1 - z0, "planche", (a, 0), teinte=t)
    for p, u in ((a, -1), (b, 1)):
        k.face((p, 0 if u < 0 else -0.045, z0), -Y * -u if u > 0 else -Y, Z, 0.045, z1 - z0, "devanture", teinte=t)
    for z in (z0 + 0.16, z1 - 0.22):
        mol(a, b, z, z + 0.06, 0.012, t, y=-0.045)


GENRES = ["noir", "store", "voile", "noir", "demi", "store", "noir", "voile"]


def etage(l, z0, z1, feuille, t, bois, volets, pas=2.55, large=1.0, g=0, balcon=(), corniche=True, trous=(), sans=()):
    """Un étage de façade : fenêtres régulières, encadrements de pierre, volets, corniche."""
    n = max(1, round(l / pas))
    w = l / n
    a0, h0, h1 = large / 2, z0 + 0.62, min(z1 - 0.45, z0 + 2.45)
    fen = [((i + 0.5) * w - a0, (i + 0.5) * w + a0, h0, h1) for i in range(n)]
    pan(0, l, z0, z1, [*[q for i, q in enumerate(fen) if i not in sans], *trous], feuille, t)
    for i, (a, b, c, d) in enumerate(fen):
        if i in sans:
            continue
        tableau(a, b, c, d, 0.16, "pierre", (0.9, 0.88, 0.84), bas=True)
        fenetre(a, b, c, d, 0.16, bois, GENRES[(i * 3 + g) % 8])
        k.baguette(a - 0.12, b + 0.12, c - 0.09, c, 0.10, feuille="pierre", dessus="pierre")
        k.baguette(a - 0.14, b + 0.14, d, d + 0.13, 0.07, feuille="pierre", dessus="pierre")
        if volets is not None:
            v = min(0.52, (w - large) / 2 - 0.04)
            volet(a - v - 0.02, a - 0.02, c, d, volets)
            volet(b + 0.02, b + v + 0.02, c, d, volets)
        if i in balcon:
            garde(a - 0.10, b + 0.10, c - 0.02, 0.36)
    if corniche:
        k.baguette(0, l, z1 - 0.22, z1 - 0.06, 0.16, feuille="pierre", dessus="pierre", pas=4.0)
        k.baguette(0, l, z1 - 0.06, z1, 0.24, feuille="zinc", dessus="zinc", pas=4.0)


def garde(a, b, z, out):
    """Un garde-corps de fer devant une fenêtre."""
    k.pave(a, -out, z - 0.08, b, 0, z, "pierre", sans="y+")
    for h in (0.10, 0.62):
        k.pave(a, -out, z + h, b, -out + 0.022, z + h + 0.022, "ivoire", sans="x- x+", teinte=FER)
        for u in (a, b - 0.022):
            k.pave(u, -out, z + h, u + 0.022, 0, z + h + 0.022, "ivoire", sans="y- y+", teinte=FER)
    n = round((b - a) / 0.13)
    for i in range(n + 1):
        u = a + (b - a - 0.012) * i / n
        k.face((u, -out + 0.004, z), X, Z, 0.014, 0.62, "ivoire", teinte=FER)
        k.face((u + 0.014, -out + 0.004, z), -X, Z, 0.014, 0.62, "ivoire", teinte=FER)


def rez(l, z1, t, portes, vitrines, bandeau=0.62, garni="noir", socle=0.5, fond=0.10):
    """Une devanture de bois peint : pilastres, soubassement à panneaux, glace, imposte, bandeau d'enseigne. Portes (a, b, haut) ouvertes."""
    zb = z1 - bandeau
    libre = [(a, b) for a, b, _ in portes] + [(a, b) for a, b, *_ in vitrines]
    for a, b in K.vides(0, l, libre):
        # Entre deux ouvertures : un trumeau de menuiserie.
        lambris(a, b, 0.16, 0.92, -0.045, t, 1.0)
        lambris(a, b, 0.92, zb, -0.045, t, 1.0)
        mol(a, b, 0, 0.16, 0.075, (0.42, 0.41, 0.40), "pierre")
        for u in (a, b - 0.09):
            mol(u, u + 0.09, 0.16, zb, 0.075, t)
    for a, b, *g in vitrines:
        genre = g[0] if g else garni
        if genre is None:
            # Vraie glace du jeu : on ne fait que le cadre, des deux côtés.
            lambris(a, b, 0.14, socle, -0.045, t, 1.3)
            mol(a, b, 0, 0.14, 0.070, (0.42, 0.41, 0.40), "pierre")
        else:
            lambris(a, b, 0.16, 0.86, -0.045, t, 1.2)
            mol(a, b, 0, 0.16, 0.075, (0.42, 0.41, 0.40), "pierre")
            mol(a, b, 0.86, 0.92, 0.090, t)
            fenetre(a + 0.05, b - 0.05, 0.92, zb, fond, t, genre, 1)
            for u, s in ((a, 1), (b, -1)):
                k.pave(min(u, u + 0.05 * s), -0.045, 0.92, max(u, u + 0.05 * s), fond, zb, "devanture", sans="z- z+", teinte=t)
            mol(a, b, zb - 0.05, zb, 0.060, t)
            # L'appui et le dessous du linteau : sans eux, on verrait à travers le mur.
            k.face((a, -0.002, 0.919), X, Y, b - a, fond + 0.004, "devanture", (0.2, 0.2), pas=1.2, teinte=t)
            k.face((a, fond + 0.002, zb - 0.001), X, -Y, b - a, fond + 0.004, "devanture", (0.2, 0.2), pas=1.2, teinte=t)
    for a, b, h in portes:
        for u in (a - 0.10, b):
            mol(u, u + 0.10, 0, max(h, zb), 0.095, t)
        if h < zb - 0.02:
            lambris(a, b, h, zb, -0.045, t, 1.2)
            mol(a, b, h, h + 0.05, 0.070, t)
    # Le bandeau, sa corniche et deux consoles.
    lambris(0, l, zb, z1 - 0.10, -0.060, t, 2.4)
    mol(0, l, zb - 0.015, zb + 0.035, 0.095, t)
    mol(0, l, z1 - 0.10, z1 - 0.03, 0.15, t)
    k.baguette(-0.02, l + 0.02, z1 - 0.03, z1, 0.21, feuille="zinc", dessus="zinc", pas=4.0)


def gouttiere(x, z1):
    k.tube([(x, -0.07, 0.05), (x, -0.07, z1)], 0.045, 6, "zinc", None)
    for z in (1.2, z1 * 0.72):
        k.pave(x - 0.065, -0.12, z, x + 0.065, 0, z + 0.05, "zinc", sans="y+")


def facade_sud():
    """Tout le côté de l'HÔTEL, vu de la rue (y = 4) : trois immeubles, une galerie sous le deuxième."""
    # L'HÔTEL, de 0,6 à 14.
    with k.pose(14.0, 4.0, 0, 180):
        u = lambda a, b: (14.0 - b, 14.0 - a)
        portes = [(a, b, h) for a, b, _, h in PLAN.passages("x", 3.72, 0.6, 14.0, ("hotel",))]
        # Une vitrine s'efface là où maps.ts perce une porte.
        vitrines = [q for q in ((0.95, 1.75, "voile"), (4.25, 5.95, "store"), (6.15, 7.85, "voile"), (8.05, 9.75, "demi"), (12.25, 13.55, "store")) if not any(a - 0.1 < q[1] and q[0] < b + 0.1 for a, b, _ in portes)]
        rez(13.4, H0, LIE, [(*u(a, b), h) for a, b, h in portes], [(*u(a, b), g) for a, b, g in vitrines], garni="voile")
        for a, b, _ in portes:
            p, q = u(a, b)
            tableau(p, q, 0, 2.35, 0.27, "devanture", LIE)
        etage(13.4, H0, 6.5, "pierre", None, BLANC_CASSE, BLEU_GRIS, 2.68, 1.05, 0, balcon=(2, 4), sans=(0, 1))  # l'enseigne de l'HÔTEL
    # La galerie : cinq piliers, un arc plat entre deux ; l'étage passe par-dessus.
    with k.pose(34.0, 4.0, 0, 180):
        k.baguette(0, 20, 2.95, H0, 0.02, y=0.0, feuille="pierre", dessus="pierre", pas=4.0)
        k.face((0, 0.60, 2.95), X, -Y, 20, 0.60, "pierre", (0, 0), pas=4.0)
        k.face((20, 0.60, 2.95), -X, Z, 20, H0 - 2.95, "pierre", (0, 0), pas=4.0)
        etage(20.0, H0, 6.5, "enduit", (0.86, 0.72, 0.52), BLANC_CASSE, (0.24, 0.13, 0.08), 2.5, 0.95, 3, balcon=(1, 6), sans=(3, 4))  # celle de la GALERIE
    k.face((14.0, 4.0, H0 - 0.35 + 0.34), X, -Y, 20, 2.2, "enduit", (0, 0), pas=4.0, teinte=(0.80, 0.74, 0.64))
    for (x,) in PLAN.meubles("pilier", [(15.0,), (19.5,), (24.0,), (28.5,), (33.0,)], cle=lambda s: ((s["x0"] + s["x1"]) / 2,)):
        with k.pose(x, 3.7):
            for s in (0, 90, 180, 270):
                with k.pose(rot=s):
                    k.baguette(-0.31, 0.31, 0, 0.26, 0.06, y=-0.25, feuille="pierre", dessus="pierre", teinte=(0.7, 0.7, 0.7))
                    k.face((-0.25, -0.25, 0.26), X, Z, 0.5, 2.50, "pierre", (x, 0.1))
                    k.baguette(-0.30, 0.30, 2.72, 2.95, 0.05, y=-0.25, feuille="pierre", dessus="pierre")
    # Le fond de la galerie : soubassement de chêne, enduit crème, trois devantures closes.
    with k.pose(34.0, 1.8, 0, 180):
        for a, b in K.vides(0, 20, []):
            k.face((a, -0.004, 1.06), X, Z, b - a, H0 - 1.06, "enduit", (a, 1.0), pas=2.2, teinte=(0.92, 0.80, 0.60))
            lambris(a, b, 0.16, 1.0, -0.012, HAVANE, 1.25)
            mol(a, b, 0, 0.16, 0.03, (0.42, 0.41, 0.40), "pierre")
            mol(a, b, 1.0, 1.07, 0.04, HAVANE)
            mol(a, b, 2.88, 3.0, 0.05, PLATRE, "ivoire")
    for y0, y1, x, rot in ((1.8, 4.0, 14.0, 90), (1.8, 4.0, 34.0, -90)):
        if rot < 0:
            with k.pose(x, y1, 0, rot):
                k.face((0, -0.003, 0), X, Z, 2.2, H0, "enduit", (0, 0), pas=2.2, teinte=(0.92, 0.80, 0.60))
    # L'angle est : un commerce fermé, rideaux tirés.
    with k.pose(47.4, 4.0, 0, 180):
        u = lambda a, b: (47.4 - b, 47.4 - a)
        rez(13.4, H0, OCRE, [], [(*u(35.0, 37.6), "store"), (*u(38.6, 40.0), "noir"), (*u(41.0, 43.6), "store"), (*u(44.4, 46.6), "demi")], garni="store")
        etage(13.4, H0, 6.5, "brique", None, BLANC_CASSE, None, 2.68, 1.05, 5, balcon=(0, 4), sans=(1, 2))  # celle du CINÉMA
        for a in (0.12, 13.28):
            gouttiere(a, 6.3)
    with k.pose(14.0, 4.0, 0, 180):
        gouttiere(0.1, 6.3)


def facades_cotes():
    """Les deux bouts de la rue et le fond des cours."""
    for cote, x, rot, t, volets, g in (("o", 0.6, 90, (0.80, 0.70, 0.56), (0.15, 0.12, 0.10), 1), ("e", 47.4, -90, (0.72, 0.66, 0.60), BLEU_GRIS, 4)):
        with k.pose(x, 4.0 if rot > 0 else 34.0, 0, rot):
            l = 29.4 if rot > 0 else 30.0
            d = 0 if rot > 0 else 0.6
            with k.pose(d, 0):
                l = 29.4
                v = (lambda y: y - 4.0) if rot > 0 else (lambda y: 33.4 - y)
                for a, b in K.vides(0, l, sorted(tuple(sorted((v(a), v(b)))) for a, b, bas, _ in PLAN.passages("y", 0.3 if rot > 0 else 47.7, 4.0, 33.4, ("facade",)) if bas < 0.7)):
                    k.baguette(a, b, 0, 0.7, 0.05, feuille="pierre", dessus="pierre", pas=4.0, teinte=(0.72, 0.70, 0.68))
                trous = [(*(sorted((v(a), v(b)))), bas, min(haut, 3.2)) for a, b, bas, haut in PLAN.passages("y", 0.3 if rot > 0 else 47.7, 4.0, 33.4, ("facade",))]
                pan(0, l, 0.7, 3.3, trous, "enduit", t, pas=3.0) if trous else k.face((0, 0, 0.7), X, Z, l, 2.6, "enduit", (0, 0.7), pas=3.0, teinte=t)
                k.baguette(0, l, 3.22, 3.36, 0.07, feuille="pierre", dessus="pierre", pas=4.0)
                etage(l, H0, 6.5, "enduit", t, BLANC_CASSE, volets, 3.2, 1.0, g, balcon=(1, 4))
                # Au pied : portes cochères et soupiraux, peints dans le mur.
                for i, a in enumerate((2.2, 12.4, 21.6)):
                    lambris(a, a + 1.9, 0.02, 2.5, -0.03, (HAVANE, ARDOISE, LIE)[i], 0.95)
                    for u in (a - 0.16, a + 1.9):
                        k.baguette(u, u + 0.16, 0, 2.5, 0.09, feuille="pierre", dessus="pierre")
                    k.baguette(a - 0.22, a + 2.12, 2.5, 2.74, 0.12, feuille="pierre", dessus="pierre")
    with k.pose(0.6, 33.4, 0, 0):
        trous = [(a - 0.6, b - 0.6, bas, min(haut, 4.0)) for a, b, bas, haut in PLAN.passages("x", 33.7, 0.6, 47.4, ("facade",))]
        pan(0, 46.8, 0, 5.0, trous, "brique", (0.72, 0.70, 0.70), pas=4.0) if trous else k.face((0, 0, 0), X, Z, 46.8, 5.0, "brique", (0, 0), pas=4.0, teinte=(0.72, 0.70, 0.70))
        k.baguette(0, 46.8, 4.86, 5.0, 0.10, feuille="pierre", dessus="pierre", pas=4.0)
        for x in np.arange(3.9, 46, 7.8):
            k.pave(x - 0.22, -0.16, 0, x + 0.22, 0, 4.7, "brique", sans="y+ z-", teinte=(0.72, 0.70, 0.70))


# --- Boutiques ----------------------------------------------------------------------------------------------
class Boutique:
    """Un commerce : ses bouts en x, sa couleur, sa matière du dehors. Portes, vitrine et bouches d'aération se lisent dans maps.ts."""

    def __init__(s, x0, x1, t, mur, tm):
        s.x0, s.x1, s.t, s.mur, s.tm = x0, x1, t, mur, tm
        e = 0.15
        trous = {c: PLAN.passages(axe, plan, a, b, ("boutique",)) for c, (axe, plan, a, b) in dict(s=("x", 13 + e, x0, x1), n=("x", 23 - e, x0, x1), o=("y", x0 + e, 13, 23), e=("y", x1 - e, 13, 23)).items()}
        s.portes = {c: [q[:2] for q in t_ if q[2] < 0.05 and q[3] > 1.5] for c, t_ in trous.items()}
        s.bouches = {c: [q[:2] for q in t_ if q[3] < 1.5] for c, t_ in trous.items()}
        s.vitre = next(q[:2] for q in trous["s"] if q[2] > 0.05)


S, N, E_ = 13.0, 23.0, 0.3
BOUTIQUES = dict(
    bijoux=Boutique(3.0, 12.0, HAVANE, "enduit", (0.80, 0.66, 0.48)),
    disques=Boutique(14.5, 23.0, CREME, "brique", None),
    bar=Boutique(25.5, 34.0, ARDOISE, "enduit", (0.52, 0.50, 0.50)),
    occasion=Boutique(36.0, 45.0, LIE, "brique", (0.80, 0.74, 0.72)),
)
#: Le dedans de chaque commerce : bas de mur, teinte, haut de mur, teinte, sol, teinte, poutres.
DEDANS = dict(
    bijoux=("devanture", HAVANE, "enduit", (0.86, 0.72, 0.50), "noyer", (1.30, 1.16, 1.0)),
    disques=("devanture", (0.52, 0.30, 0.16), "brique", (1.9, 1.75, 1.5), "planche", (1.95, 1.7, 1.4)),
    bar=("devanture", ARDOISE, "enduit", (0.70, 0.56, 0.38), "carreaux", (0.88, 0.88, 0.92)),
    occasion=("planche", (0.95, 0.78, 0.60), "enduit", (0.70, 0.60, 0.50), "planche", (1.75, 1.55, 1.32)),
)


#: Les trémies : une échelle monte dans chacune.
TROUS = {nom: PLAN.tremies(b.x0, S, b.x1, N, 3.3) for nom, b in BOUTIQUES.items()}


def decoupe(x0, y0, x1, y1, trous):
    """Un rectangle moins des trous, en rectangles."""
    xs = sorted({x0, x1} | {q for h in trous for q in (h[0], h[2])})
    ys = sorted({y0, y1} | {q for h in trous for q in (h[1], h[3])})
    return [(a, c, b, d) for a, b in zip(xs, xs[1:]) for c, d in zip(ys, ys[1:]) if not any(h[0] < (a + b) / 2 < h[2] and h[1] < (c + d) / 2 < h[3] for h in trous)]


def boutique(nom):
    b = BOUTIQUES[nom]
    # Dehors.
    for cote in "snoe":
        p, l, u = pose_mur(cote, b.x0, S, b.x1, N)
        with p:
            portes = [u(*q) for q in b.portes[cote]]
            if cote == "s":
                rez(l, 3.2, b.t, [(*q, 2.4) for q in portes], [(*u(*b.vitre), None)], bandeau=0.60, socle=0.5)
                p0, p1 = u(*b.vitre)
                tableau(p0, p1, 0.5, 2.6, E_, "devanture", b.t, bas=True)
                mol(p0, p1, 0.5, 0.56, 0.08, b.t)
                for q in np.linspace(p0, p1, 4)[1:3]:
                    k.pave(q - 0.022, 0.08, 0.5, q + 0.022, 0.22, 2.6, "devanture", sans="z- z+", teinte=b.t)
                k.pave(p0, 0.08, 2.14, p1, 0.22, 2.18, "devanture", sans="x- x+", teinte=b.t)
            else:
                bas = [(*u(*q), 0, 1.02) for q in b.bouches[cote]]
                pan(0, l, 0, 3.2, [*[(*q, 0, 2.4) for q in portes], *bas], b.mur, b.tm)
                for q0, q1 in K.vides(0, l, portes + [q[:2] for q in bas]):
                    k.baguette(q0, q1, 0, 0.34, 0.03, feuille="pierre", dessus="pierre", pas=4.0, teinte=(0.6, 0.6, 0.6))
                for q in portes:
                    for w in (q[0] - 0.14, q[1]):
                        k.baguette(w, w + 0.14, 0, 2.4, 0.045, feuille="pierre", dessus="pierre")
                    k.baguette(q[0] - 0.18, q[1] + 0.18, 2.4, 2.62, 0.07, feuille="pierre", dessus="pierre")
            for q in portes:
                tableau(*q, 0, 2.4, E_, "devanture" if cote == "s" else b.mur, b.t if cote == "s" else b.tm)
            # Le bord du toit : une bande de zinc.
            if cote != "s":
                k.baguette(-0.03, l + 0.03, 3.2, 3.41, 0.05, feuille="zinc", dessus="zinc", pas=4.0)
    # Dedans.
    fb, tb, fh, th, fs, ts = DEDANS[nom]
    x0, x1, y0, y1 = b.x0 + E_, b.x1 - E_, S + E_, N - E_
    k.face((b.x0, S, 0.005), X, Y, b.x1 - b.x0, N - S, fs, (0, 0), pas=2.4, teinte=ts)
    for a, b_, c, d in decoupe(x0, y0, x1, y1, TROUS[nom]):
        k.face((a, d, 3.196), X, -Y, c - a, d - b_, "enduit", (a, b_), pas=3.0, teinte=(0.80, 0.72, 0.60))
    for y in np.arange(y0 + 0.95, y1, 2.0):
        # Une poutre s'arrête au bord d'une trémie.
        for a, c in K.vides(x0, x1, [(h[0] - 0.05, h[2] + 0.05) for h in TROUS[nom] if h[1] - 0.12 < y < h[3] + 0.12]):
            k.pave(a, y - 0.09, 3.03, c, y + 0.09, 3.196, "noyer", sans="z+", pas=3.0, teinte=(0.50, 0.46, 0.42))
    for cote in "snoe":
        p, l, u = pose_dedans(cote, x0, y0, x1, y1)
        with p:
            trous = [(*u(*q), 0, 2.4) for q in b.portes[cote]] + [(*u(*q), 0, 1.02) for q in b.bouches[cote]]
            if cote == "s":
                trous.append((*u(*b.vitre), 0.5, 2.6))
            pan(0, l, 1.0, 3.2, trous, fh, th)
            for q0, q1 in K.vides(0, l, [q[:2] for q in trous if q[2] == 0]):
                z = 0.5 if cote == "s" and any(q[2] > 0 and q[0] < (q0 + q1) / 2 < q[1] for q in trous) else 1.0
                seg = [(q0, q1, 1.0)]
                if cote == "s":
                    v0, v1 = u(*b.vitre)
                    seg = [(c, d, 1.0) for c, d in K.vides(q0, q1, [(v0, v1)])] + ([(max(q0, v0), min(q1, v1), 0.5)] if q0 < v1 and q1 > v0 else [])
                for c, d, h in seg:
                    if d - c < 0.02:
                        continue
                    if fb == "devanture":
                        lambris(c, d, 0.10, h - 0.05, -0.012, tb, 1.15)
                    else:
                        k.face((c, -0.012, 0.10), X, Z, d - c, h - 0.15, fb, (c, 0), pas=1.2, teinte=tb)
                    mol(c, d, 0, 0.10, 0.022, tb if fb == "devanture" else (0.4, 0.3, 0.2))
                    mol(c, d, h - 0.05, h, 0.035, tb if fb == "devanture" else (0.4, 0.3, 0.2))
            for q in trous:
                if q[2] == 0 and q[3] > 2:
                    for w in (q[0] - 0.12, q[1]):
                        mol(w, w + 0.12, 0, 2.4, 0.035, tb if fb == "devanture" else (0.4, 0.3, 0.2))
                    mol(q[0] - 0.14, q[1] + 0.14, 2.4, 2.54, 0.045, tb if fb == "devanture" else (0.4, 0.3, 0.2))


def ecran(x0, y0, x1, y1, t, feuille="devanture", h=2.1):
    """Les écrans des boutiques : un bâti de bois, trois registres de panneaux, un chapeau."""
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        a = l / 2
        for s in (0, 180):
            with k.pose(rot=s):
                n, w = K.travees(l, 0.95)
                mol(-a, a, 0, 0.12, 0.02, t, y=-e, bouts=False)
                if feuille == "devanture":
                    lambris(-a, a, 0.12, 0.98, -e, t, 0.95)
                    lambris(-a, a, 1.06, h - 0.12, -e, t, 0.95)
                else:
                    k.face((-a, -e, 0.12), X, Z, l, h - 0.24, feuille, (0, 0), pas=1.2, teinte=t)
                mol(-a, a, 0.98, 1.06, 0.03, t, y=-e, bouts=False)
                mol(-a, a, h - 0.12, h - 0.03, 0.03, t, y=-e, bouts=False)
        k.pave(-a - 0.015, -e - 0.04, h - 0.03, a + 0.015, e + 0.04, h, "noyer", sans="z-", teinte=(0.6, 0.55, 0.5))
        for s in (-1, 1):
            k.pave(s * a - 0.02, -e - 0.012, 0, s * a + 0.02, e + 0.012, h - 0.03, "devanture", sans="z- z+", teinte=t)


#: Comptoirs : couleur du corps, dessus, puis ce qui change. Un nouveau prend l'habit du premier.
COMPTOIRS = {(5.6, 17.0, 8.6, 17.7): (HAVANE, "ivoire", "devanture", (0.52, 0.48, 0.44)), (17.1, 17.0, 20.1, 17.7): ((0.52, 0.30, 0.16), "noyer", "devanture", None),
             (27.56, 17.0, 28.18, 17.7): (ARDOISE, "zinc", "devanture", (1.3, 1.3, 1.3)), (29.42, 17.0, 30.3, 17.7): (ARDOISE, "zinc", "devanture", (1.3, 1.3, 1.3)), (38.6, 17.0, 41.6, 17.7): ((0.95, 0.78, 0.60), "noyer", "planche", None)}


def interieurs():
    for c in PLAN.meubles("comptoir", COMPTOIRS, (0, 13, 48, 23)):
        corps, dessus, feuille, joue = COMPTOIRS.get(c, COMPTOIRS[(5.6, 17.0, 8.6, 17.7)])
        comptoir(*c, corps, dessus, feuille, joue=joue)
    B, D, A, O = (0.42, 0.23, 0.11), (0.52, 0.30, 0.16), (0.14, 0.18, 0.25), (0.95, 0.78, 0.60)
    ECRANS = {(5.7, 14.4, 5.86, 16.6): (B, "devanture"), (8.5, 17.8, 8.66, 19.6): (B, "devanture"), (4.8, 20.12, 6.78, 20.28): (B, "devanture"), (8.02, 20.12, 9.3, 20.28): (B, "devanture"),
              (15.6, 14.9, 17.0, 15.06): (D, "devanture"), (27.4, 14.4, 27.56, 18.4): (A, "devanture"), (25.8, 20.5, 27.6, 20.66): (A, "devanture"),
              (37.4, 14.3, 39.0, 14.46): (O, "planche"), (40.0, 20.4, 43.0, 20.56): (O, "planche")}
    for q in PLAN.meubles("paravent", ECRANS, z0=0):
        t, f = ECRANS.get(q, (B, "devanture"))
        ecran(*q, t, f)


# --- Toits --------------------------------------------------------------------------------------------------
SOUCHES = [(5.0, 14.7, 6.1, 15.6, 5.7), (6.6, 18.6, 8.2, 19.4, 4.5), (14.5, 13.0, 15.5, 13.8, 5.7), (21.8, 13.0, 22.9, 13.8, 5.7), (21.7, 21.6, 22.8, 22.5, 5.7), (37.6, 14.4, 39.2, 15.2, 4.5)]


def toits():
    for nom, b in BOUTIQUES.items():
        f, t = ("planche", (0.80, 0.72, 0.62)) if nom == "bar" else ("zinc", (0.86, 0.88, 0.92) if nom != "disques" else (0.66, 0.68, 0.72))
        for x0, y0, x1, y1 in decoupe(b.x0, S, b.x1, N, TROUS[nom]):
            k.face((x0, y0, 3.404), X, Y, x1 - x0, y1 - y0, f, (x0, y0), pas=3.6, teinte=t)
        for h in TROUS[nom]:
            for cote in "snoe":
                p, l, _ = pose_dedans(cote, *h)
                with p:
                    k.face((0, 0, 3.196), X, Z, l, 0.21, "zinc", teinte=(0.6, 0.6, 0.6))
    for x0, x1, t in ((3.0, 8.6, HAVANE), (39.4, 45.0, LIE)):
        with k.pose(x0, 13.0):
            l = x1 - x0
            for s, y in ((0, 0.0), (180, 0.18)):
                with k.pose(l / 2, y, 0, s):
                    lambris(-l / 2, l / 2, 3.42, 4.12, -0.004, t, 1.4)
            k.pave(-0.02, -0.05, 4.12, l + 0.02, 0.23, 4.25, "zinc", sans="z-", pas=3.0)
            for u in (0, l):
                k.pave(u - 0.01, 0, 3.4, u + 0.01, 0.18, 4.12, "devanture", sans="z- z+", teinte=t)
    for x0, y0, x1, y1, z1 in PLAN.meubles("souche", SOUCHES, cle=lambda s: (s["x0"], s["y0"], s["x1"], s["y1"], s["z1"])):
        k.pave(x0, y0, 3.4, x1, y1, z1 - 0.24, "brique", sans="z- z+", teinte=(0.92, 0.86, 0.84))
        k.pave(x0 - 0.06, y0 - 0.06, z1 - 0.24, x1 + 0.06, y1 + 0.06, z1 - 0.10, "pierre", sans="", teinte=(0.7, 0.7, 0.7))
        k.pave(x0, y0, z1 - 0.10, x1, y1, z1, "brique", sans="z-", teinte=(0.6, 0.55, 0.53))
        if x1 - x0 < 1.3:
            for q in (0.3, 0.7):
                with k.pose(x0 + (x1 - x0) * q, (y0 + y1) / 2, z1):
                    k.tour([(0.11, 0), (0.09, 0.30), (0.11, 0.33), (0.08, 0.34)], 8, "enduit", teinte=(0.62, 0.30, 0.18))
    # La sortie de toit du BAR : planches, un chapeau de zinc.
    for x0, y0, x1, y1 in ((28.35, 18.5, 28.5, 20.55), (28.5, 18.5, 30.0, 18.65), (28.5, 20.4, 30.0, 20.55)):
        k.pave(x0, y0, 3.4, x1, y1, 5.5, "planche", sans="z-", teinte=(0.86, 0.74, 0.60), pas=1.2)
    k.pave(28.23, 18.38, 5.5, 30.14, 20.67, 5.62, "zinc")


# --- Murs, palissades, verdure ------------------------------------------------------------------------------
MURS = [(0.6, 22.7, 3.0, 23.0), (0.6, 27.5, 7.5, 27.8), (10.5, 27.5, 19.5, 27.8), (22.0, 27.5, 27.0, 27.8), (23.05, 27.8, 23.35, 29.6), (23.05, 31.6, 23.35, 33.4), (29.5, 27.5, 38.0, 27.8), (41.5, 27.5, 47.4, 27.8)]
PALISSADES = [(10.9, 23.05, 11.06, 24.7), (11.2, 10.4, 13.2, 10.56), (12.4, 4.2, 12.56, 7.6), (12.4, 24.3, 14.4, 24.46), (13.2, 25.4, 13.36, 27.5), (16.0, 8.4, 16.16, 11.6), (17.3, 11.0, 17.46, 12.6), (18.0, 8.6, 20.0, 8.76),
              (19.4, 4.1, 21.2, 4.26), (20.4, 25.2, 20.56, 27.5), (20.6, 8.4, 20.76, 10.2), (22.3, 5.8, 22.46, 7.4), (22.5, 23.05, 22.66, 25.4), (24.2, 4.6, 24.36, 7.2), (3.4, 25.9, 3.56, 27.5), (30.8, 5.0, 30.96, 7.6),
              (35.4, 23.05, 35.56, 25.4), (40.6, 6.0, 40.76, 9.0), (43.0, 25.2, 43.16, 27.5), (6.2, 8.6, 6.36, 11.4), (8.3, 23.05, 8.46, 24.6)]
BACS = [(19.4, 28.6, 20.0, 30.0), (20.6, 5.2, 22.0, 5.8), (24.6, 31.4, 26.2, 32.0), (26.8, 9.6, 27.4, 11.4), (3.0, 6.6, 5.0, 7.2), (37.4, 28.6, 38.0, 30.0), (41.8, 10.0, 43.8, 10.6)]


def murs():
    for x0, y0, x1, y1 in PLAN.meubles("mur", MURS):
        for cote in "snoe":
            p, l, _ = pose_mur(cote, x0, y0, x1, y1)
            with p:
                k.face((0, 0, 0.3), X, Z, l, 2.16, "brique", (x0 + y0, 0.3), pas=3.0, teinte=(0.86, 0.82, 0.80))
                k.baguette(-0.03, l + 0.03, 0, 0.3, 0.03, feuille="pierre", dessus="pierre", pas=4.0, teinte=(0.55, 0.55, 0.55), bouts=False)
        k.pave(x0 - 0.05, y0 - 0.05, 2.46, x1 + 0.05, y1 + 0.05, 2.6, "pierre", sans="", pas=3.0, teinte=(0.72, 0.70, 0.66))


def palissade(x0, y0, x1, y1, g):
    """Planches debout entre deux poteaux, deux traverses, un chapeau de guingois. Mille deux cents triangles de moins que l'ancienne."""
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    t = [(1.0, 0.95, 0.90), (0.82, 0.78, 0.76), (1.1, 0.92, 0.74)][g % 3]
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        a = l / 2
        for s in (0, 180):
            with k.pose(rot=s):
                k.face((-a, -e + 0.035, 0.03), X, Z, l, 2.02, "planche", (g * 0.45, 0.02 * g), pas=1.2, teinte=t)
                for z in (0.34, 1.66):
                    k.baguette(-a, a, z, z + 0.11, 0.035, y=-e + 0.035, feuille="noyer", dessus="noyer", teinte=(0.62, 0.55, 0.48), bouts=False)
        n = max(1, round(l / 1.6))
        for i in range(n + 1):
            u = -a + 0.045 + (l - 0.09) * i / n
            k.pave(u - 0.045, -e - 0.002, 0, u + 0.045, e + 0.002, 2.06, "noyer", sans="z- z+", teinte=(0.50, 0.44, 0.38))
        k.pave(-a - 0.02, -e - 0.02, 2.05, a + 0.02, e + 0.02, 2.1, "noyer", teinte=(0.58, 0.52, 0.46))


def bac(x0, y0, x1, y1, g):
    """Un bac de planches cerclé de fer, et de vraies feuilles."""
    alongx = x1 - x0 > y1 - y0
    l, e = (x1 - x0, (y1 - y0) / 2) if alongx else (y1 - y0, (x1 - x0) / 2)
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0 if alongx else 90):
        a = l / 2
        for s, (u, v) in zip((0, 180, 90, -90), ((a, e), (a, e), (e, a), (e, a))):
            with k.pose(rot=s):
                k.face((-u, -v, 0.06), X, Z, 2 * u, 0.86, "planche", (g * 0.3, 0.1), pas=1.2, teinte=(1.0, 0.82, 0.64))
                k.baguette(-u - 0.02, u + 0.02, 0, 0.08, 0.02, y=-v, feuille="pierre", dessus="pierre", bouts=False, teinte=(0.5, 0.5, 0.5))
                for z in (0.24, 0.70):
                    k.baguette(-u - 0.008, u + 0.008, z, z + 0.05, 0.010, y=-v, feuille="ivoire", dessus="ivoire", bouts=False, teinte=FER)
                k.baguette(-u - 0.03, u + 0.03, 0.92, 1.0, 0.03, y=-v, feuille="noyer", dessus="noyer", bouts=False, teinte=(0.62, 0.55, 0.48))
                k.face((-u - 0.03, -v - 0.03, 1.0), X, Y, 2 * u + 0.06, 0.09, "noyer", teinte=(0.62, 0.55, 0.48))
        k.face((-a + 0.05, -e + 0.05, 0.955), X, Y, l - 0.1, 2 * e - 0.1, "pave", teinte=(0.36, 0.28, 0.22))
        n = max(2, round(l / 0.5))
        for i in range(n):
            K.plante(-a + (i + 0.5) * l / n, 0.03 * (-1) ** i, 0.95, g * 5 + i)


def verdure():
    for g, b in enumerate(PLAN.meubles("bac", BACS)):
        bac(*b, g)
    # Le carré du milieu : une margelle de pierre, un if taillé, des feuilles au pied.
    x0, y0, x1, y1 = 22.0, 7.8, 26.0, 9.2
    for cote in "snoe":
        p, l, _ = pose_mur(cote, x0, y0, x1, y1)
        with p:
            k.face((0, 0, 0), X, Z, l, 0.47, "pierre", (0, 0.05), pas=2.4)
            k.baguette(-0.04, l + 0.04, 0.45, 0.55, 0.04, feuille="pierre", dessus="pierre", bouts=False, teinte=(0.85, 0.85, 0.85))
            k.face((-0.04, -0.04, 0.55), X, Y, l + 0.08, 0.22, "pierre", (0, 0.1), pas=2.4, teinte=(0.85, 0.85, 0.85))
    k.face((x0 + 0.15, y0 + 0.15, 0.51), X, Y, x1 - x0 - 0.3, y1 - y0 - 0.3, "pave", teinte=(0.36, 0.28, 0.22))
    for i, x in enumerate((22.45, 22.95, 25.05, 25.55)):
        for j, y in enumerate((8.2, 8.8)):
            K.plante(x, y, 0.5, 40 + i * 3 + j)
    # L'if taillé : un cœur sombre et plein, celui des règles, sous une peau de petites feuilles serrées.
    r = np.random.default_rng(5)
    zs, rx = np.array([0.52, 0.7, 1.3, 2.0, 2.6, 2.82, 2.88]), np.array([0.53, 0.555, 0.555, 0.53, 0.47, 0.32, 0.02])
    a = np.linspace(0, math.tau, 17)
    carre = lambda t: 1 / np.maximum(np.abs(np.cos(t)), np.abs(np.sin(t))) ** 0.8
    P = np.array([np.stack([24.0 + q * np.cos(a) * carre(a), 8.5 + q * 0.79 * np.sin(a) * carre(a), np.full(17, z)], 1) for z, q in zip(zs, rx)])
    k.nappe(P[::-1], np.array([[(t * 0.45, z * 0.75) for t in a] for z in zs])[::-1], "enduit", teinte=(0.045, 0.070, 0.035))
    n = 620
    for i in range(n):
        z = 0.6 + 2.25 * r.random() ** 0.92
        t = math.tau * r.random()
        q = float(np.interp(z, zs, rx))
        if z > 2.72:
            q *= r.random() ** 0.5
        c = np.array([24.0 + (q + 0.012) * math.cos(t) * carre(t), 8.5 + (q * 0.79 + 0.012) * math.sin(t) * carre(t), z + 0.02])
        dehors = np.array([math.cos(t), math.sin(t), 0.25 + 1.6 * max(0, z - 2.55)])
        dehors /= np.linalg.norm(dehors)
        u = np.cross(dehors, r.normal(size=3))
        u /= np.linalg.norm(u)
        v = np.cross(dehors, u) + dehors * 0.55
        l, w = r.uniform(0.042, 0.070), r.uniform(0.022, 0.034)
        vert = np.array([0.085, 0.135, 0.060]) * r.uniform(0.65, 1.7)
        with k.avec(detail=i % 2 == 1):
            k.mail([c - v * l, c + u * w, c + v * l, c - u * w], np.broadcast_to(dehors, (4, 3)), [(0.1, 0.1), (0.14, 0.14), (0.1, 0.18), (0.06, 0.14)], "enduit", [(0, 1, 2), (0, 2, 3), (0, 2, 1), (0, 3, 2)], vert)


def affiches():
    """De vieilles affiches, collées de travers sur les palissades et le mur de la ruelle : papier jauni, un aplat, un médaillon."""
    r = np.random.default_rng(12)
    fonds = [(0.62, 0.16, 0.10), (0.12, 0.17, 0.27), (0.72, 0.50, 0.20), (0.50, 0.44, 0.36)]
    # (x, y, z, sens du regard) : vers le sud 0, le nord 180, l'ouest 270, l'est 90.
    for i, (x, y, z, rot) in enumerate(((12.2, 10.385, 1.25, 0), (18.7, 8.585, 1.3, 0), (19.4, 8.575, 1.2, 0), (20.3, 4.275, 1.3, 180), (6.375, 10.2, 1.25, 90), (15.985, 9.6, 1.3, 270), (24.375, 6.0, 1.3, 90),
                                        (40.585, 7.4, 1.25, 270), (30.785, 6.2, 1.3, 270), (13.3, 24.475, 1.3, 180), (4.6, 27.48, 1.45, 0), (24.4, 27.48, 1.5, 0), (34.2, 27.48, 1.45, 0))):
        with k.pose(x, y, z, rot, (0, r.uniform(-4, 4))):
            w, h = r.uniform(0.28, 0.36), r.uniform(0.42, 0.52)
            f = fonds[i % 4]
            k.face((-w, 0, -h), X, Z, 2 * w, 2 * h, "ivoire", (r.random(), r.random()), teinte=(0.80, 0.72, 0.56))
            k.face((-w + 0.04, -0.002, -h + 0.18), X, Z, 2 * w - 0.08, 2 * h - 0.22, "ivoire", (r.random(), 0.2), teinte=f)
            # Le médaillon : l'étoile des carreaux de ciment, agrandie.
            q = 0.17
            k.mail([(-q, -0.004, -0.02), (q, -0.004, -0.02), (q, -0.004, 2 * q - 0.02), (-q, -0.004, 2 * q - 0.02)], np.broadcast_to((0, -1, 0), (4, 3)), [(0.04, 0.04), (0.36, 0.04), (0.36, 0.36), (0.04, 0.36)], "carreaux", [(0, 1, 2), (0, 2, 3)], (0.95, 0.88, 0.70))
            for j, (a, b) in enumerate(((-0.24, 0.05), (-0.13, 0.03))):
                k.face((-w + 0.09, -0.004, a), X, Z, 2 * w - 0.18, b, "ivoire", teinte=(0.85, 0.76, 0.58))
            k.face((-w + 0.09, -0.002, -h + 0.06), X, Z, (2 * w - 0.18) * r.uniform(0.5, 1), 0.05, "ivoire", teinte=(0.10, 0.09, 0.08))


def bouchons_murs():
    """En petite zone, le BAR n'a pas de bouche à l'est."""
    with k.pose(34.0, 0, 0, 90):
        k.face((18.75, 0, 0), X, Z, 1.0, 1.02, "enduit", (18.75, 0), teinte=BOUTIQUES["bar"].tm)
    with k.pose(33.7, 0, 0, -90):
        panneau(-19.75, -18.75, 0.10, 0.95, -0.012, ARDOISE)
        k.face((-19.75, 0, 0.95), X, Z, 1.0, 0.07, "devanture", (0.3, 0.3), teinte=ARDOISE)


def bouchons_toits():
    """Ni de trous dans les toits du BAR et d'OCCASION."""
    for (x0, y0, x1, y1), f, t in ((TROUS["bar"][0], "planche", (0.80, 0.72, 0.62)), (TROUS["occasion"][0], "zinc", (0.86, 0.88, 0.92))):
        k.face((x0, y0, 3.404), X, Y, x1 - x0, y1 - y0, f, (x0, y0), teinte=t)
        k.face((x0, y1, 3.194), X, -Y, x1 - x0, y1 - y0, "enduit", teinte=(0.80, 0.72, 0.60))


# --- Kiosques -----------------------------------------------------------------------------------------------
KIOSQUES = [(9.0, 7.4, 11.6, 9.6), (35.6, 7.4, 38.2, 9.6)]
#: Papiers des revues : brique, crème, ocre, ardoise, brun, sang-de-bœuf.
PAPIERS = [(0.62, 0.20, 0.12), (0.90, 0.82, 0.64), (0.78, 0.54, 0.20), (0.16, 0.21, 0.30), (0.34, 0.22, 0.14), (0.42, 0.09, 0.08)]


def kiosques():
    """
    Le kiosque à journaux : soubassement peint, revues sur trois tringles devant un verre dépoli, bandeau d'opaline, toit de zinc aux cotes des règles. Son globe est
    posé là où maps.ts met la lampe ; tout ce qui luit la suit.
    """
    for g, (x0, y0, x1, y1) in enumerate(PLAN.meubles("kiosque", KIOSQUES)):
        r = np.random.default_rng(40 + g)
        t = (LIE, HAVANE)[g % 2]
        lx, ly, h = x1 - x0, y1 - y0, 2.7
        with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
            for rot, a, b in ((0, lx, ly), (180, lx, ly), (90, ly, lx), (-90, ly, lx)):
                with k.pose(rot=rot):
                    y, c = -b / 2, a / 2
                    lambris(-c, c, 0.16, 0.90, y, t, 0.85)
                    k.baguette(-c, c, 0, 0.16, 0.03, y=y, feuille="pierre", dessus="pierre", teinte=(0.55, 0.55, 0.55))
                    mol(-c - 0.03, c + 0.03, 0.90, 0.97, 0.07, t, y=y)
                    k.face((-c, y, 0.969), X, Y, a, 0.09, "devanture", (0.3, 0.3), teinte=t)
                    # Un seul montant par angle : chaque côté bâtit celui de sa gauche.
                    k.pave(-c, y, 0.97, -c + 0.09, y + 0.09, 2.06, "devanture", sans="z- z+", teinte=t)
                    with k.avec(lueur=0.13):
                        k.face((-c + 0.09, y + 0.08, 0.97), X, Z, a - 0.18, 1.09, "ivoire", (0.2, 0.3), teinte=(1.0, 0.72, 0.38))
                    # Trois rangs de revues, un peu de travers, sur leur tringle.
                    for j in range(3):
                        z = 1.02 + j * 0.345
                        k.face((-c + 0.09, y + 0.035, z), X, Z, a - 0.18, 0.018, "ivoire", teinte=(0.5, 0.36, 0.16))
                        n = int((a - 0.24) / 0.235)
                        for i in range(n):
                            if r.random() < 0.12:
                                continue
                            u = -c + 0.14 + i * (a - 0.28) / n
                            w, p = r.uniform(0.17, 0.205), PAPIERS[r.integers(6)]
                            with k.avec(lueur=0.10):
                                k.face((u, y + 0.030 + 0.012 * r.random(), z + 0.005), X, Z, w, r.uniform(0.25, 0.30), "ivoire", (r.random(), r.random()), teinte=p)
                            with k.avec(detail=True, lueur=0.10):
                                k.face((u + 0.02, y + 0.027, z + 0.20), X, Z, w - 0.04, 0.035, "ivoire", teinte=PAPIERS[(r.integers(5) + 1) % 6])
                    mol(-c, c, 2.04, 2.09, 0.03, t, y=y)
                    with k.avec(lueur=0.55):
                        k.face((-c + 0.03, y - 0.004, 2.09), X, Z, a - 0.06, 0.32, "ivoire", (0.4, 0.1), teinte=(1.0, 0.80, 0.50))
                    n = round(a / 0.65)
                    for i in range(n + 1):
                        u = -c + (a - 0.03) * i / n
                        k.pave(u, y - 0.015, 2.09, u + 0.03, y, 2.41, "devanture", sans="y+ z- z+", teinte=t)
                    # L'avancée du toit, celle des règles : une frise dentelée, une rive de zinc.
                    k.face((-c - 0.22, y - 0.22, 2.44), X, Z, a + 0.44, 0.16, "zinc", (0, 0), pas=1.2, teinte=(0.72, 0.74, 0.78))
                    k.face((-c - 0.22, y, 2.40), X, -Y, a + 0.44, 0.22, "devanture", (0.3, 0.3), teinte=t)
                    with k.avec(detail=True):
                        m = round((a + 0.44) / 0.11)
                        for i in range(m):
                            u = -c - 0.22 + (a + 0.44) * (i + 0.5) / m
                            k.mail([(u - 0.045, y - 0.222, 2.44), (u, y - 0.222, 2.37), (u + 0.045, y - 0.222, 2.44)], np.broadcast_to((0, -1, 0), (3, 3)), [(0, 0.1), (0.05, 0), (0.1, 0.1)], "zinc", [(0, 1, 2)], (0.72, 0.74, 0.78))
                    k.mail([(-c - 0.22, y - 0.22, 2.60), (c + 0.22, y - 0.22, 2.60), (0.28, -0.28, 2.72), (-0.28, -0.28, 2.72)], np.broadcast_to((0, -0.10, 0.99), (4, 3)), [(0, 0), (1.8, 0), (1.2, 0.9), (0.6, 0.9)], "zinc", [(0, 1, 2), (0, 2, 3)], (0.86, 0.88, 0.92))
            k.tour([(0.28, 2.70), (0.16, 2.76), (0.06, 2.78), (0.06, 2.80), (0.10, 2.82)], 14, bande="mat")
            with k.avec(lueur=1.0):
                k.tour([(0.09, 2.82), (0.16, 2.88), (0.185, 2.98), (0.15, 3.08), (0.06, 3.14), (0, 3.15)], 14, "ivoire", teinte=(1.0, 0.80, 0.50))


# --- Véhicules ----------------------------------------------------------------------------------------------
VOITURES = [(27.0, 30.6, 31.2, 32.4), (34.0, 30.6, 38.2, 32.4), (15.0, 4.6, 19.2, 6.4), (29.0, 9.6, 33.2, 11.4)]
FOURGONS = [(42.6, 30.2, 47.0, 32.1)]
VERRE, GOMME, CHROME = (0.030, 0.036, 0.050), (0.035, 0.033, 0.033), dict(bande="mat")
#: Un coin de marbre sans veine : sa peau lisse sert de laque et de vitre.
LISSE = lambda s, t: (0.62 + 0.02 * s, 0.30 + 0.02 * t)


def laque(p, t, fin=False):
    """Une surface laquée en grille, vue du côté où ∂n × ∂m regarde."""
    p = np.asarray(p, float)
    m, n = p.shape[:2]
    with k.avec(detail=fin):
        k.nappe(p, np.array([[LISSE(j / n, i / m) for j in range(n)] for i in range(m)]), "ivoire", teinte=t)


def roue(x, y, s, r=0.31, e=0.20):
    """Pneu, jante peinte, enjoliveur. `s` : le côté qu'elle montre."""
    with k.pose(x, y, r, penche=(90 * s, 0)):
        k.tour([(r - 0.02, -e), (r, -e + 0.03), (r, -0.02), (r - 0.035, 0.012), (0.20, 0.0)], 18, "ivoire", teinte=GOMME)
        k.tour([(0.20, 0.0), (0.17, -0.02), (0.10, 0.0)], 14, "ivoire", teinte=(0.60, 0.54, 0.44))
        k.tour([(0.10, 0.0), (0.085, 0.022), (0, 0.032)], 12, bande="mat")


def voiture(x0, y0, x1, y1, g, demi):
    """
    Une berline ronde d'avant-guerre, 4,20 m. Elle tient dans les tranches de volumes.ts (`VOITURE`) : caisse jusqu'à 0,90, pavillon à 1,39. L'avant regarde +x.
    """
    t = (LIE, (0.66, 0.56, 0.42), (0.050, 0.046, 0.050), (0.24, 0.12, 0.065))[g % 4]
    u = np.linspace(0, math.pi / 2, 7)
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 180 if demi else 0):
        # La caisse, d'un bout à l'autre : demi-largeur et hauteur du dessus, puis une section arrondie.
        X_ = np.array([-2.10, -2.06, -1.90, -1.60, -1.0, -0.2, 0.6, 1.2, 1.7, 1.98, 2.08, 2.10])
        L_ = np.array([0.70, 0.82, 0.875, 0.895, 0.90, 0.90, 0.90, 0.89, 0.875, 0.85, 0.80, 0.70])
        H_ = np.array([0.56, 0.70, 0.82, 0.885, 0.90, 0.90, 0.895, 0.875, 0.83, 0.77, 0.71, 0.62])
        sec = lambda x, l, h: [(x, l * math.cos(a) ** 0.35, 0.44 + (h - 0.44) * math.sin(a) ** 0.8) for a in u]
        for s in (1, -1):
            P = np.array([[(x, s * l, 0.30), *[(a, s * b, c) for a, b, c in sec(x, l, h)]] for x, l, h in zip(X_, L_, H_)])
            laque(P if s > 0 else P[:, ::-1], t)
            # Un jonc de chrome à la ceinture, un marchepied.
            k.tube([(x, s * (l + 0.004), 0.70 - 0.02 * abs(x)) for x, l in zip(X_[2:-3], L_[2:-3])], 0.010, 4, **CHROME)
            k.pave(-0.92, min(s * 0.80, s * 0.90), 0.27, 0.92, max(s * 0.80, s * 0.90), 0.32, "ivoire", teinte=GOMME)
            for x in (1.32, -1.30):
                # L'aile : un arc qui coiffe la roue.
                a = np.linspace(-0.25, math.pi + 0.25, 11)
                q = np.array([[(x + rr * math.cos(b), s * yy, 0.31 + rr * math.sin(b)) for b in a] for rr, yy in ((0.36, 0.905), (0.40, 0.90), (0.43, 0.84), (0.44, 0.70))])
                laque(q[:, ::-1] if s > 0 else q, t)
                k.face((x - 0.36, s * 0.70, 0.30) if s < 0 else (x + 0.36, s * 0.70, 0.30), X if s < 0 else -X, Z, 0.72, 0.36, "ivoire", (0.62, 0.3), teinte=(0.02, 0.02, 0.02))
                roue(x, s * 0.885, 1 if s < 0 else -1)
        # Les deux bouts, fermés.
        for i, s in ((0, -1), (-1, 1)):
            q = sec(X_[i], L_[i], H_[i])
            p = [(X_[i], -L_[i], 0.30), *[(a, -b, c) for a, b, c in q], *[(a, b, c) for a, b, c in q[::-1]], (X_[i], L_[i], 0.30)]
            tri = [(0, j, j + 1) for j in range(1, len(p) - 1)]
            k.mail(p, np.broadcast_to((s, 0, 0), (len(p), 3)), [LISSE(0, 0)] * len(p), "ivoire", tri if s < 0 else [v[::-1] for v in tri], t)
        # Le pavillon : une bande peinte, les glaces, le toit.
        niv = ((0.86, -1.68, 0.98, 0.775), (0.94, -1.62, 0.90, 0.770), (1.24, -1.44, 0.52, 0.715), (1.33, -1.30, 0.34, 0.64), (1.385, -1.05, 0.10, 0.44), (1.40, -0.60, -0.30, 0.05))

        def tour_(z, a, b, l):
            """Le contour du pavillon à une hauteur, dans le sens direct, coins arrondis."""
            v = np.linspace(0, math.tau, 25)
            c, d = np.cos(v), np.sin(v)
            return [((a + b) / 2 + (b - a) / 2 * np.sign(p) * abs(p) ** 0.42, l * np.sign(q) * abs(q) ** 0.42, z) for p, q in zip(c, d)]
        R = [tour_(*n) for n in niv]
        for i, c in ((0, t), (1, VERRE), (2, t), (3, t), (4, t)):
            laque(np.array([R[i], R[i + 1]])[::-1], c)
        for s in (-1, 1):
            for x, w in ((-1.22, 0.07), (-0.34, 0.06)):
                # Montants : ils suivent la pente des glaces.
                p = np.array([(x - w / 2, s * 0.776, 0.93), (x + w / 2, s * 0.776, 0.93), (x * 0.86 - 0.06 + w / 2, s * 0.722, 1.245), (x * 0.86 - 0.06 - w / 2, s * 0.722, 1.245)])
                k.mail(p, np.broadcast_to((0, s, 0), (4, 3)), [LISSE(0, 0)] * 4, "ivoire", [(0, 1, 2), (0, 2, 3)] if s < 0 else [(0, 2, 1), (0, 3, 2)], t)
            with k.avec(detail=True):
                k.pave(-0.20, min(s * 0.90, s * 0.93), 0.62, -0.06, max(s * 0.90, s * 0.93), 0.64, bande="poli")
        # Pare-chocs, calandre, phares éteints, feux.
        for x, s in ((2.10, 1), (-2.10, -1)):
            k.tube([(x - s * 0.10, -0.90, 0.42), (x + s * 0.02, -0.74, 0.42), (x + s * 0.045, 0, 0.42), (x + s * 0.02, 0.74, 0.42), (x - s * 0.10, 0.90, 0.42)], 0.032, 6, **CHROME)
        for y in np.linspace(-0.24, 0.24, 9):
            k.pave(2.055, y - 0.008, 0.47, 2.125, y + 0.008, 0.68 - 0.25 * abs(y), bande="mat", sans="x- z-")
        for y in (-0.60, 0.60):
            with k.pose(1.99, y, 0.68, 0, (0, 90)):
                k.tour([(0.06, -0.12), (0.105, -0.02), (0.112, 0.03), (0.10, 0.04)], 12, bande="mat")
                k.tour([(0.10, 0.04), (0.06, 0.058), (0, 0.064)], 12, "ivoire", teinte=(0.42, 0.40, 0.36))
            with k.pose(-2.04, y, 0.62, 0, (0, -90)):
                k.tour([(0.05, 0.0), (0.045, 0.03), (0, 0.035)], 8, "ivoire", teinte=(0.30, 0.03, 0.025))


def fourgon(x0, y0, x1, y1):
    """Un fourgon de livraison en tôle nervurée. Tranches de volumes.ts (`FOURGON`) : caisse à 1,24, coffre à 2, pavillon à 2,12."""
    t, bas = (0.70, 0.62, 0.48), LIE
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        for s in (0, 180):
            with k.pose(rot=s):
                d = 1 if s == 0 else -1
                a, b = (-2.15, 1.72) if d > 0 else (-1.72, 2.15)
                # Le flanc : bas peint, nervures au-dessus, et l'avant plus bas.
                k.face((-2.16 if d > 0 else -2.16, -0.925, 0.30), X, Z, 4.32, 0.66, "ivoire", LISSE(0, 0), teinte=bas)
                k.face((a, -0.922, 0.96), X, Z, b - a, 1.0, "zinc", (0, 0), pas=1.3, teinte=t)
                k.face((1.72 if d > 0 else -2.16, -0.920, 0.96), X, Z, 0.44, 0.28, "ivoire", LISSE(0, 0), teinte=t)
                k.baguette(a, b, 0.94, 0.98, 0.012, y=-0.925, bande="mat")
                # La portière et sa glace.
                c = 0.62 if d > 0 else -1.52
                k.face((c, -0.930, 1.16), X, Z, 0.90, 0.62, "ivoire", LISSE(0, 0), teinte=VERRE)
                for p, q, z0, z1 in ((c - 0.03, c, 0.36, 1.84), (c + 0.90, c + 0.93, 0.36, 1.84), (c, c + 0.90, 1.78, 1.82), (c, c + 0.90, 1.12, 1.16)):
                    k.face((p, -0.934, z0), X, Z, q - p, z1 - z0, "ivoire", LISSE(0, 0), teinte=(0.04, 0.04, 0.045))
                for x in (1.31, -1.33):
                    q = np.linspace(-0.1, math.pi + 0.1, 9)
                    laque(np.array([[(d * x + r * math.cos(v), y, 0.34 + r * math.sin(v)) for v in q] for r, y in ((0.40, -0.70), (0.42, -0.94), (0.36, -0.945))])[:, ::-1], bas)
                    k.face((d * x - 0.36, -0.928, 0.30), X, Z, 0.72, 0.38, "ivoire", LISSE(0, 0), teinte=(0.02, 0.02, 0.02))
                    roue(d * x, -0.90, 1, 0.34)
        # Le nez, le pare-brise, le toit.
        k.face((2.16, -0.925, 0.30), Y, Z, 1.85, 0.94, "ivoire", LISSE(0, 0), teinte=t)
        n = (0.62, 0, 0.78)
        for (xa, za), (xb, zb), c, y in (((2.16, 1.24), (1.72, 1.30), t, 0.925), ((1.72, 1.30), (1.40, 1.96), VERRE, 0.84), ((1.40, 1.96), (0.54, 2.08), t, 0.925)):
            e = np.array((zb - za, 0, xa - xb), float)
            k.mail([(xa, -y, za), (xa, y, za), (xb, y, zb), (xb, -y, zb)], np.broadcast_to(e / np.linalg.norm(e), (4, 3)), [LISSE(0, 0)] * 4, "ivoire", [(0, 1, 2), (0, 2, 3)], c)
        for s in (-1, 1):
            for w0, w1 in ((0.84, 0.925),):
                p = [(1.72, s * w0, 1.30), (1.72, s * w1, 1.30), (1.40, s * w1, 1.96), (1.40, s * w0, 1.96)]
                k.mail(p, np.broadcast_to((0.9, 0, 0.44), (4, 3)), [LISSE(0, 0)] * 4, "ivoire", [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], t)
            k.mail([(1.72, s * 0.925, 1.24), (2.16, s * 0.925, 1.24), (1.72, s * 0.925, 1.30)], np.broadcast_to((0, s, 0), (3, 3)), [LISSE(0, 0)] * 3, "ivoire", [(0, 1, 2)] if s < 0 else [(0, 2, 1)], t)
            k.mail([(1.72, s * 0.925, 1.30), (1.72, s * 0.925, 1.96), (1.40, s * 0.925, 1.96)], np.broadcast_to((0, s, 0), (3, 3)), [LISSE(0, 0)] * 3, "ivoire", [(0, 1, 2)] if s < 0 else [(0, 2, 1)], t)
        a = np.linspace(0, math.pi, 7)
        k.nappe(np.array([[(x, -0.925 * math.cos(v), 1.95 + 0.16 * math.sin(v) ** 0.7) for x in (-2.15, -1.0, 0.54)] for v in a]), np.array([[(x, 0.3 * i) for x in (0, 1.15, 2.7)] for i in range(7)]), "zinc", teinte=t)
        # L'arrière : deux vantaux, leurs charnières.
        k.face((-2.16, 0.925, 0.30), -Y, Z, 1.85, 0.66, "ivoire", LISSE(0, 0), teinte=bas)
        k.face((-2.15, 0.925, 0.96), -Y, Z, 1.85, 1.0, "zinc", (0, 0), teinte=t)
        p = [(-2.15, 0, 1.96), *[(-2.15, 0.925 * math.cos(v), 1.95 + 0.16 * math.sin(v) ** 0.7) for v in a]]
        k.mail(p, np.broadcast_to((-1, 0, 0), (len(p), 3)), [LISSE(0, 0)] * len(p), "ivoire", [(0, i + 1, i) for i in range(1, len(p) - 1)], t)
        k.pave(-2.17, -0.008, 0.36, -2.15, 0.008, 1.94, "ivoire", sans="x+", teinte=(0.04, 0.04, 0.045))
        for y in (-0.70, 0.70):
            with k.pose(2.16, y, 0.74, 0, (0, 90)):
                k.tour([(0.12, -0.02), (0.125, 0.02), (0.11, 0.035)], 12, bande="mat")
                k.tour([(0.11, 0.035), (0, 0.05)], 12, "ivoire", teinte=(0.42, 0.40, 0.36))
        for x, s in ((2.18, 1), (-2.18, -1)):
            k.pave(min(x, x - s * 0.05), -0.90, 0.36, max(x, x - s * 0.05), 0.90, 0.46, bande="mat")


def sur_les_toits():
    """Le pigeonnier : des planches, trois rangs de trous et leur perchoir, un toit de zinc. Le réservoir : une cuve de tôle cerclée."""
    for x0, y0, x1, y1 in PLAN.meubles("pigeonnier", [(20.3, 16.9, 22.0, 18.5)]):
        for cote in "snoe":
            p, l, _ = pose_mur(cote, x0, y0, x1, y1)
            with p:
                k.face((0, 0, 3.4), X, Z, l, 1.86, "planche", (x0, 0), pas=1.2, teinte=(0.86, 0.72, 0.58))
                for u in (0, l - 0.09):
                    k.pave(u, -0.025, 3.4, u + 0.09, 0, 5.26, "noyer", sans="y+ z-", teinte=(0.62, 0.54, 0.46))
                for z in (3.4, 4.24, 5.16):
                    k.pave(0, -0.022, z, l, 0, z + 0.09, "noyer", sans="y+ x- x+", teinte=(0.62, 0.54, 0.46))
                if cote in "se":
                    n = 4
                    for j in range(2):
                        z = 4.44 + j * 0.36
                        for i in range(n):
                            u = 0.22 + (l - 0.44) * (i + 0.5) / n
                            a = np.linspace(0, math.pi, 7)
                            q = [(u - 0.075, -0.006, z), (u + 0.075, -0.006, z), *[(u + 0.075 * math.cos(t), -0.006, z + 0.10 + 0.075 * math.sin(t)) for t in a]]
                            k.mail(q, np.broadcast_to((0, -1, 0), (len(q), 3)), [LISSE(0, 0)] * len(q), "ivoire", [(0, i_, i_ + 1) for i_ in range(1, len(q) - 1)], (0.02, 0.018, 0.018))
                        k.pave(0.14, -0.10, z - 0.045, l - 0.14, 0, z - 0.02, "noyer", sans="y+", teinte=(0.62, 0.54, 0.46))
        k.pave(x0 - 0.09, y0 - 0.09, 5.26, x1 + 0.09, y1 + 0.09, 5.50, "zinc", pas=1.0, teinte=(0.70, 0.72, 0.76))
    for x0, y0, x1, y1 in PLAN.meubles("reservoir", [(39.4, 19.6, 41.0, 21.2)]):
        for cote in "snoe":
            p, l, _ = pose_mur(cote, x0, y0, x1, y1)
            with p:
                k.face((0, 0, 3.4), X, Z, l, 2.2, "zinc", (0, 0), pas=1.1, teinte=(0.62, 0.46, 0.38))
                for z in (3.4, 4.1, 4.8, 5.48):
                    k.baguette(-0.02, l + 0.02, z, z + 0.10, 0.035, feuille="zinc", dessus="zinc", teinte=(0.34, 0.27, 0.24))
                for u in np.linspace(0.12, l - 0.12, 7):
                    with k.avec(detail=True):
                        for z in (4.15, 4.85):
                            k.pave(u - 0.012, -0.045, z - 0.012, u + 0.012, -0.03, z + 0.012, "zinc", sans="y+", teinte=(0.34, 0.27, 0.24))
        k.face((x0, y0, 5.59), X, Y, x1 - x0, y1 - y0, "zinc", teinte=(0.50, 0.42, 0.38))
        k.tube([(x0 - 0.05, y0 + 0.25, 3.42), (x0 - 0.05, y0 + 0.25, 5.2)], 0.035, 6, "zinc", None, teinte=(0.34, 0.27, 0.24))


def vehicules():
    # Une voiture sur deux est retournée, comme dans les règles (`carTurn`).
    for g, v in enumerate(PLAN.meubles("voiture", VOITURES, (0, 0, 48, 34))):
        voiture(*v, g, g % 2 == 1)
    for v in PLAN.meubles("fourgon", FOURGONS, (0, 0, 48, 34)):
        fourgon(*v)


# --- Ce qui s'ajoute au lieu ----------------------------------------------------------------------------------
OFFICE = {"socle": ("pierre", (0.72, 0.70, 0.68), 2.4), "brique": ("brique", (0.86, 0.82, 0.80), 2.4), "bas": ("devanture", HAVANE, 1.6), "enduit": ("enduit", (0.80, 0.68, 0.50), 2.0),
          "pave": ("pave", (1.75, 1.70, 1.64), 2.4), "plancher": ("planche", (1.75, 1.55, 1.32), 2.0), "toit": ("zinc", (0.86, 0.88, 0.92), 2.4), "plafond": ("enduit", (0.80, 0.72, 0.60), 2.0)}
MACONS = ("boutique", "mur", "facade", "hotel", "dalle")


def couvert(x, y):
    """Y a-t-il un plafond au-dessus ?"""
    return any(s["x0"] < x < s["x1"] and s["y0"] < y < s["y1"] and s["z0"] > 2 for s in PLAN.ici("dalle", "facade"))


def sorte_office(look, axe, sens, x, y, z):
    """Dehors, brique sur un socle de pierre et pavés ; sous un toit, boiserie, enduit et plancher."""
    q = [x, y]
    if axe < 2:
        q[axe] += 0.1 * sens
    dedans_ = couvert(*q) and z < 3.3
    if axe == 2:
        return "plafond" if sens < 0 else "toit" if z > 2 else "plancher" if dedans_ else "pave"
    return ("bas" if z < 1.0 else "enduit") if dedans_ else "toit" if look == "dalle" else "socle" if z < 0.34 else "brique"


def neuf():
    """Ce qu'on ajoute au lieu dans maps.ts s'habille d'office."""
    batit_neuf(k, PLAN, MACONS, ICI / "connu.json", (0.6, 0.6, 47.4, 33.4), sorte_office, OFFICE, ([], [], [0.34, 1.0]))
    encadre(k, PLAN, ("boutique", "mur", "facade", "hotel"), ICI / "connu.json", (0.6, 0.6, 47.4, 33.4), 0.14, 0.05, "pierre")


# --- Assemblage ---------------------------------------------------------------------------------------------
PIECES = [sols, hotel, facade_sud, facades_cotes, *[lambda n=n: boutique(n) for n in BOUTIQUES], interieurs, toits, murs, verdure, affiches, kiosques, vehicules, sur_les_toits, neuf]


def construit():
    K.PESE.clear()
    for f in PIECES:
        nom = f.__name__ if f.__name__ != "<lambda>" else f"boutique {f.__defaults__[0]}"
        d = len(k.fin)
        f()
        K.PESE.append((nom, d, len(k.fin)))
    d = len(k.fin)
    for g, p in enumerate(PLAN.meubles("palissade", PALISSADES)):
        palissade(*p, g)
    K.PESE.append(("palissades", d, len(k.fin)))
    # Les plafonds percés aussi : un trou dans le toit en est un dans le plafond.
    fins = [sum(map(len, k.fin))]
    for f in (bouchons_murs, bouchons_toits):
        f()
        fins.append(sum(map(len, k.fin)))
    m = k.reuni()
    # Morceaux : 0 les murs et les sols, 1 ce qui cache la vue d'en haut, 2 et 3 les mêmes en plus pour la petite zone.
    c, i = m["p"][m["tri"]].mean(1), np.arange(len(m["tri"]))
    dans = np.zeros(len(c), bool)
    for x0, y0, x1, y1 in [(0.6, 0.6, 13.7, 3.44), (14, 1.8, 34, 4.0), *((b.x0 - 0.1, S - 0.3, b.x1 + 0.1, N + 0.1) for b in BOUTIQUES.values())]:
        dans |= (c[:, 0] > x0) & (c[:, 0] < x1) & (c[:, 1] > y0) & (c[:, 1] < y1)
    s = (dans & (c[:, 2] > 3.0)) * 1
    s[(i >= fins[0]) & (i < fins[1])] = 2
    s[i >= fins[1]] = 3
    m["secteurs"] = s
    return m


def cuit(m):
    """Les creux, par sommet. Dehors, l'ombre des angles ; dedans, celle des meubles."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device, s.cycles.samples = "CYCLES", "CPU", 32
    s.world = bpy.data.worlds.new("w")
    s.world.light_settings.distance = 0.9
    me = bpy.data.meshes.new("rue")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    me.normals_split_custom_set_from_vertices(m["n"].tolist())
    me.materials.append(bpy.data.materials.new("m"))
    o = bpy.data.objects.new("rue", me)
    s.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    a = me.color_attributes.new("creux", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = a
    t = time.time()
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    b = np.empty(len(me.vertices) * 4, np.float32)
    me.color_attributes["creux"].data.foreach_get("color", b)
    print(f"creux : {time.time() - t:.0f} s", flush=True)
    return b.reshape(-1, 4)[:, 0].astype(float)


if __name__ == "__main__":
    t = time.time()
    m = construit()
    print(f"assemblé en {time.time() - t:.1f} s : {len(m['p'])} sommets, {len(m['tri'])} triangles, {int((~m['fin']).sum())} au cran bas")
    print("  " + ", ".join(f"{q} {a}/{b}" for q, (a, b) in sorted(K.poids().items(), key=lambda x: -x[1][0])))
    maquette.demande(opt, m, "/atelier/images/rue.json")
    if "--poids" in opt:
        sys.exit()
    c = np.ones(len(m["p"])) if "--sans-cuisson" in opt else cuit(m)
    Path("/atelier/models/rue").mkdir(exist_ok=True)
    # Ce qui luit retient le rang de son kiosque : le jeu y branche la lampe de la map.
    lampe = np.zeros(len(m["p"]))
    for i, (x0, y0, x1, y1) in enumerate(KIOSQUES):
        lampe[(m["p"][:, 0] > x0 - 0.3) & (m["p"][:, 0] < x1 + 0.3) & (m["p"][:, 1] > y0 - 0.3) & (m["p"][:, 1] < y1 + 0.3) & (m["eff"][:, 0] > 0)] = (i + 1) / 15
    K.ecrit(m, c, np.zeros((len(m["p"]), 3)), lampe, Path("/atelier/models/rue/rue.glb"), entier=True, secteurs=m["secteurs"])
