"""
Le dehors des trois lieux : la rue du fourgon, le pâté de maisons et son passage, le parvis, la façade. Volumes de packages/shared/src/games/theheist/outside.ts.
Tout y est fixe : aucun vigile n'y va et aucune règle n'y lit la lumière. Elle est donc cuite ici, une fois : becs de gaz, fenêtres, enseignes, lune, rebonds compris.

    sh art/blender/dehors.sh [casino|metro|rue|portes…] [--poids] [--sans-cuisson] [--maquette=… --oeil=… --vers=…]
Écrit /atelier/models/dehors/<lieu>.glb et portes.glb. Les douze feuilles sont celles de la rue, et ses façades aussi (rue/kit.py).
"""
import importlib.util
import math
import sys
import time
from pathlib import Path

import numpy as np

ICI = Path(__file__).parent
sys.path[:0] = [str(ICI.parent / "salle")]
spec = importlib.util.spec_from_file_location("rue_kit", ICI.parent / "rue" / "kit.py")
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)
import maquette  # noqa: E402
from outils import X, Y, Z  # noqa: E402
from plan import Plan  # noqa: E402

K, k = R.K, R.k
LIE, HAVANE, CREME, ARDOISE, OCRE, FER, BLANC = R.LIE, R.HAVANE, R.CREME, R.ARDOISE, R.OCRE, R.FER, R.BLANC_CASSE
AMBRE, NUIT = (1.0, 0.74, 0.42), (0.05, 0.055, 0.07)
#: Largeur, profondeur, sol, côté de l'approche : -1 au sud du bâtiment, 1 au nord. Comme dans outside.ts.
LIEUX = {"casino": dict(w=46, d=40, f=0.0, cote=-1), "metro": dict(w=56, d=33, f=1.1, cote=-1), "rue": dict(w=48, d=34, f=0.0, cote=1)}
LAMPES = []
#: Premier sommet de chaque carreau : quatre coins pris sous la menuiserie, puis un point du dedans, dont ils prennent la lumière.
CARREAUX = []
#: Et ceux qui sont de verre : le jeu y peint le reflet de la rue (outdoors.ts).
VERRES = []


class Terrain:
    """Repère d'un lieu : `u` le long de la façade, `d` la distance au mur en s'éloignant."""

    def __init__(self, nom):
        self.nom, q = nom, LIEUX[nom]
        self.w, self.prof, self.f, self.cote = q["w"], q["d"], q["f"], q["cote"]
        self.plan = Plan(("grande",), f"/atelier/sortie/{nom}.json")
        self.mur = 0 if self.cote < 0 else self.prof
        im = self.plan.ici("immeuble")
        self.x0, self.x1 = min(s["x0"] for s in im), max(s["x1"] for s in im)

    def y(self, d):
        return self.mur + self.cote * d

    def face(self, u0, u1, d, loin):
        """Pose un mur vu de l'extérieur, entre u0 et u1, à la distance d. `loin` : il regarde en s'éloignant du bâtiment."""
        sud = (self.cote < 0) == loin
        return k.pose(u0, self.y(d), self.f, 0) if sud else k.pose(u1, self.y(d), self.f, 180)

    def sol(self, u0, u1, d0, d1, feuille, t, z=0.0, pas=1.2):
        a, b = sorted((self.y(d0), self.y(d1)))
        k.face((u0, a, self.f + z), X, Y, u1 - u0, b - a, feuille, (u0, a + 100), pas, teinte=t)


def lampe(x, y, z, force=60, teinte=AMBRE):
    """Une lumière de cuisson, dans le repère courant."""
    r, t = k.pile[-1]
    LAMPES.append((r @ np.array([x, y, z], float) + t, force, teinte))


def lanterne(x, z=3.1, out=0.55):
    """Un bec de gaz au bout d'une potence, contre le mur y = 0."""
    k.tube([(x, 0, z + 0.32), (x, -out * 0.6, z + 0.42), (x, -out, z + 0.34)], 0.018, 5, "zinc", None, teinte=FER)
    k.pave(x - 0.05, -0.02, z + 0.12, x + 0.05, 0.0, z + 0.44, "zinc", sans="y+", teinte=FER)
    with k.pose(x, -out, z):
        k.tour([(0.02, -0.03), (0.075, 0.0), (0.12, 0.26), (0.15, 0.28), (0.05, 0.38), (0.0, 0.42)], 6, "zinc", teinte=FER, plat=True)
        with k.avec(lueur=1.0):
            k.tour([(0.078, 0.01), (0.123, 0.255)], 6, "ivoire", teinte=(1.0, 0.80, 0.50), plat=True)
    lampe(x, -out - 0.02, z + 0.02, 55)


def carreau(a, b, z0, z1, y, teinte, verre=True, feuille="ivoire", couche=False, uv=(0.2, 0.2)):
    """Un panneau au fond de son cadre, qui regarde -y : du verre, ou l'étoffe et le bois d'un store."""
    # Ni au milieu ni au tiers : un montant ou une traverse y passerait devant.
    c, d = a + (b - a) * 0.42, z0 + (z1 - z0) * 0.42
    p = [(a, y, z0), (b, y, z0), (b, y, z1), (a, y, z1), (c, y, d)]
    w = [(q[2] - z0 + uv[0], q[0] - a + uv[1]) if couche else (q[0] - a + uv[0], q[2] - z0 + uv[1]) for q in p]
    CARREAUX.append(k.nb)
    if verre:
        VERRES.append(k.nb)
    k.mail(p, np.broadcast_to((0, -1, 0), (5, 3)), w, feuille, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], teinte)


TOLE, LIN, ECRU = (0.95, 0.86, 0.74), (0.72, 0.58, 0.40), (0.80, 0.74, 0.62)


def lames(a, b, z0, z1, y):
    """Les joints d'un rideau de fer."""
    n = max(3, round((z1 - z0) / 0.24))
    for i in range(1, n):
        k.face((a, y - 0.004, z0 + (z1 - z0) * i / n), X, Z, b - a, 0.022, "zinc", teinte=(0.22, 0.20, 0.18))


def fenetre(a, b, z0, z1, e, bois, genre, barres=2):
    """Celle de la rue (rue/kit.py), pour un quartier qui dort : toujours une vitre, un store, une étoffe ou une grille, jamais un trou."""
    l, h = b - a, z1 - z0
    if genre == "rideau":
        # Un rideau de fer, sa barre de seuil et sa serrure.
        carreau(a, b, z0, z1, e, TOLE, False, "zinc", couche=True)
        lames(a, b, z0 + 0.09, z1, e)
        k.pave(a, e - 0.05, z0, b, e, z0 + 0.09, "zinc", sans="y+ z-", teinte=(0.5, 0.5, 0.52))
        k.pave((a + b) / 2 - 0.09, e - 0.075, z0 + 0.02, (a + b) / 2 + 0.09, e - 0.05, z0 + 0.13, bande="mat", sans="y+")
        return
    carreau(a, b, z0, z1, e, (0.05, 0.055, 0.07))
    if genre == "store":
        z = z0 + h * 0.42
        carreau(a, b, z, z1, e - 0.02, LIN, False)
        k.pave(a, e - 0.035, z - 0.04, b, e - 0.018, z, "noyer", sans="y+ x- x+")
    elif genre in ("voile", "demi"):
        for p, q in ((a, b),) if genre == "voile" else ((a, a + l * 0.30), (b - l * 0.24, b)):
            n = max(4, round((q - p) / 0.17))
            u = np.linspace(0, 1, n + 1)
            base = k.nb
            P = np.array([np.stack([p + (q - p) * u, e - 0.016 + 0.012 * np.cos(np.arange(n + 1) * math.pi), np.full(n + 1, z)], 1) for z in (z1, z0 + (0.03 if genre == "demi" else h * 0.34))])
            k.nappe(P, np.array([[(w * (q - p), v) for w in u] for v in (0, 1.4)]), "ivoire", teinte=ECRU)
            RIDEAUX.append((base, k.nb, len(CARREAUX) - 1))
    elif genre == "grille":
        n = max(3, round(l / 0.17))
        for i in range(1, n):
            u = a + l * i / n
            k.face((u - 0.011, e - 0.05, z0), X, Z, 0.022, h, "zinc", teinte=(0.42, 0.42, 0.44))
        for z in (z0 + h * 0.30, z0 + h * 0.72):
            k.pave(a, e - 0.068, z, b, e - 0.04, z + 0.035, "zinc", sans="y+ x- x+", teinte=(0.42, 0.42, 0.44))
    f = 0.055
    for u in (a, b - f) if genre == "grille" else (a, (a + b) / 2 - f / 2, b - f):
        k.pave(u, e - 0.06, z0, u + f, e - 0.012, z1, "devanture", sans="y+ z- z+", teinte=bois)
    for z in (z0, z1 - f):
        k.pave(a, e - 0.06, z, b, e - 0.012, z + f, "devanture", sans="y+ x- x+", teinte=bois)
    if l < 1.4 and genre != "voile":
        z = z0 + h * 0.62
        k.pave(a, e - 0.05, z - 0.018, b, e - 0.018, z + 0.018, "devanture", sans="y+ x- x+ z-", teinte=bois)


#: Plis d'étoffe : premiers et derniers sommets, et le carreau dont ils prennent la lumière.
RIDEAUX = []
R.fenetre = fenetre
large = R.panneau


def panneau(x0, x1, z0, z1, y, t):
    """Un trumeau étroit a ses quatre coins sous les moulures : il prend sa lumière en son milieu."""
    if x1 - x0 > 0.62:
        return large(x0, x1, z0, z1, y, t)
    CARREAUX.append(k.nb)
    p = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), ((x0 + x1) / 2, y, (z0 + z1) / 2)]
    k.mail(p, np.broadcast_to((0, -1, 0), (5, 3)), [(0, 0), (1.2, 0), (1.2, 0.9), (0, 0.9), (0.6, 0.45)], "devanture", [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], t)


R.panneau = panneau
R.GENRES[:] = ["voile", "store", "vitre", "demi", "store", "voile", "vitre", "demi"]


def vantail(a, b, h, y, t, vitre=0.95):
    """Une porte de boutique close, à y : panneau plein en bas, vitre et deux barreaux en haut, un bouton de laiton."""
    R.panneau(a, b, 0.02, h, y, t)
    k.pave(a + 0.02, y - 0.02, 0.0, b - 0.02, y, 0.16, bande="mat", sans="y+ z-")
    carreau(a + 0.16, b - 0.16, vitre, h - 0.16, y - 0.012, (0.05, 0.055, 0.07))
    for u in (a + 0.12, b - 0.16):
        k.pave(u, y - 0.03, vitre - 0.04, u + 0.04, y, h - 0.12, "devanture", sans="y+", teinte=t)
    for z in (vitre - 0.04, (vitre + h) / 2 - 0.1, h - 0.16):
        k.pave(a + 0.12, y - 0.03, z, b - 0.12, y, z + 0.04, "devanture", sans="y+ x- x+", teinte=t)
    k.pave(b - 0.10, y - 0.06, vitre - 0.06, b - 0.07, y, vitre + 0.12, bande="poli", sans="y+")


def allume(l, z0, z1, pas, large, lesquelles, h0=0.62):
    """Des fenêtres éclairées, aux places que `etage` leur donne."""
    n, w = K.travees(l, pas)
    for i in lesquelles:
        if i < n:
            a, b, c, d = (i + 0.5) * w - large / 2 + 0.06, (i + 0.5) * w + large / 2 - 0.06, z0 + h0 + 0.06, min(z1 - 0.45, z0 + 2.45) - 0.06
            with k.avec(lueur=0.42):
                k.face((a, 0.10, c), X, Z, b - a, d - c, "ivoire", (0.2, 0.3), teinte=(1.0, 0.70, 0.36))
            lampe((a + b) / 2, -0.35, (c + d) / 2, 5, (1.0, 0.66, 0.34))


#: Maisons du pâté : matière de l'étage, sa teinte, couleur du rez-de-chaussée, volets.
MAISONS = [("pierre", None, LIE, None), ("brique", None, CREME, (0.15, 0.12, 0.10)), ("enduit", (0.80, 0.68, 0.50), ARDOISE, (0.24, 0.13, 0.08)), ("enduit", (0.66, 0.60, 0.56), HAVANE, None), ("brique", (0.86, 0.80, 0.78), OCRE, None)]


def rangee(l, g, haut=7.0, simple=False):
    """Une rangée de maisons de `l` mètres, dans le repère d'un mur. `simple` : loin de tout, moins de moulures."""
    r = np.random.default_rng(900 + g)
    n, w = K.travees(l, 9.0)
    for i in range(n):
        feuille, t, bas, volets = MAISONS[(i * 2 + g) % len(MAISONS)]
        with k.pose(i * w, 0):
            if simple:
                k.face((0, 0, 0), X, Z, w, 3.2, "brique", (0, 0), 1.6, teinte=(0.70, 0.66, 0.64))
                k.baguette(0, w, 3.2, 3.34, 0.06, feuille="pierre", dessus="pierre", bouts=False)
                R.etage(w, 3.3, haut, feuille, t, BLANC, None, 3.0, 1.0, int(r.integers(8)), corniche=False)
                k.baguette(0, w, haut - 0.2, haut, 0.18, feuille="pierre", dessus="pierre", pas=4.0, bouts=False)
            else:
                # Une boutique : sa glace, sa porte, une seconde glace. Aucune voisine ne se ferme de la même façon.
                g1, g2 = [("rideau", "store"), ("grille", "voile"), ("store", "grille"), ("demi", "rideau")][(i + g + int(r.integers(2)) * 2) % 4]
                p, q = w * 0.44, w * 0.44 + 1.0
                R.rez(w, 3.3, bas, [(p, q, 2.3)], [(0.4, w * 0.39, g1), (w * 0.61, w - 0.4, g2)])
                vantail(p, q, 2.3, 0.06, tuple(min(1, 1.5 * c + 0.02) for c in bas))
                R.tableau(p, q, 0, 2.3, 0.06, "devanture", bas)
                # Ce que la rue rend de lumière à une devanture : sans cela, loin des lanternes, elle se perd dans le noir.
                for u in (0.25, 0.75):
                    lampe(w * u, -1.9, 2.0, 11, (1.0, 0.84, 0.62))
                R.etage(w, 3.3, haut, feuille, t, BLANC, volets, 3.0, 1.0, int(r.integers(8)), balcon=(int(r.integers(3)),))
            allume(w, 3.3, haut, 3.0, 1.0, [int(r.integers(3))] if r.random() < 0.65 else [])
            R.gouttiere(0.12, haut - 0.3)
    return n, w


def pignon(l, haut, t=(0.74, 0.70, 0.68), trous=()):
    """Un mur aveugle de brique, percé s'il le faut, sur un socle de pierre."""
    R.pan(0, l, 0.0, haut, trous, "brique", t, pas=1.5)
    for a, b in K.vides(0, l, [q[:2] for q in trous if q[2] < 0.1]):
        k.baguette(a, b, 0, 0.34, 0.03, feuille="pierre", dessus="pierre", bouts=False, pas=3, teinte=(0.62, 0.60, 0.58))
    k.baguette(0, l, haut - 0.16, haut, 0.10, feuille="pierre", dessus="pierre", bouts=False, pas=3, teinte=(0.8, 0.78, 0.74))


def chambranle(a, b, h, feuille="pierre", t=None, w=0.18):
    for u in (a - w, b):
        k.baguette(u, u + w, 0, h, 0.06, feuille=feuille, dessus=feuille, teinte=t)
    k.baguette(a - w - 0.04, b + w + 0.04, h, h + 0.22, 0.09, feuille=feuille, dessus=feuille, teinte=t)
    # Un seuil de pierre claire et sa lumière : c'est ce qui fait repérer la porte de loin.
    k.face((a, 0, 0.008), X, Y, b - a, 0.62, "pierre", (0, 0), 0.5, teinte=(1.0, 0.95, 0.86))
    k.face((a - 0.25, -1.25, 0.008), X, Y, b - a + 0.5, 1.25, "pierre", (0, 0), 0.5, teinte=(1.35, 1.28, 1.15))
    lampe((a + b) / 2, -0.35, h + 0.05, 26)
    # Le jour du mur, jusqu'à la porte que pose le jeu.
    k.face((a, 0, 0), Y, Z, 0.45, h, "pierre", teinte=(0.6, 0.6, 0.6))
    k.face((b, 0.45, 0), -Y, Z, 0.45, h, "pierre", teinte=(0.6, 0.6, 0.6))
    k.face((a, 0.45, h), X, -Y, b - a, 0.45, "pierre", teinte=(0.5, 0.5, 0.5))


def texte(s, h, z, y=-0.05, relief=0.05, lueur=0.9, teinte=(1.0, 0.78, 0.44)):
    """Des lettres centrées sur x = 0, de `h` mètres, dressées devant le mur."""
    import bpy

    c = bpy.data.curves.new("t", "FONT")
    c.body, c.align_x, c.size, c.extrude, c.resolution_u = s, "CENTER", h * 1.4, relief / 2, 4
    o = bpy.data.objects.new("t", c)
    me = o.to_mesh()
    me.calc_loop_triangles()
    P = np.array([v.co for v in me.vertices])
    for t in me.loop_triangles:
        q = P[list(t.vertices)]
        n = np.array(t.normal)
        if n[2] < -0.5:
            continue
        p = np.stack([q[:, 0], y - q[:, 2] - relief / 2, z + q[:, 1]], 1)
        with k.avec(lueur=lueur if n[2] > 0.5 else 0.0):
            k.mail(p, np.broadcast_to((n[0], -n[2], n[1]), (3, 3)), [(0.3, 0.3)] * 3, "ivoire", [(0, 1, 2)], teinte if n[2] > 0.5 else LIE)
    o.to_mesh_clear()


# --- Posé sur la place ------------------------------------------------------------------------------------------
def banc(l, e, h):
    """Trois lattes sur deux pieds de fonte."""
    for i in range(3):
        y = -e / 2 + i * e / 3
        k.pave(-l / 2, y + 0.01, h - 0.05, l / 2, y + e / 3 - 0.01, h, "noyer", sans="z-", teinte=(1.0, 0.86, 0.70))
    for u in (-l / 2 + 0.22, l / 2 - 0.22):
        for s in (-1, 1):
            k.pave(u - 0.03, s * (e / 2 - 0.05) - 0.03, 0, u + 0.03, s * (e / 2 - 0.05) + 0.03, h - 0.05, "zinc", sans="z- z+", teinte=(0.32, 0.32, 0.34))
        k.pave(u - 0.03, -e / 2 + 0.05, 0.14, u + 0.03, e / 2 - 0.05, 0.19, "zinc", sans="y- y+", teinte=(0.32, 0.32, 0.34))


def borne(l, e, h):
    r = l / 2
    k.tour([(r, 0), (r, 0.10), (r * 0.72, 0.16), (r * 0.60, h * 0.74), (r * 0.78, h * 0.78), (r * 0.78, h * 0.83), (r * 0.60, h * 0.86), (r * 0.45, h * 0.96), (0.0, h)], 10, "zinc", teinte=(0.36, 0.36, 0.39))


def colis(l, e, h):
    """Trois caisses de bois, une plus petite par-dessus."""
    def caisse(x0, x1, y0, y1, z0, z1, t):
        k.pave(x0, y0, z0, x1, y1, z1, "planche", sans="z-", teinte=t)
        for s in (0, 180):
            with k.pose((x0 + x1) / 2, (y0 + y1) / 2, 0, s):
                a, b = (x1 - x0) / 2, (y1 - y0) / 2
                for z in (z0 + 0.03, z1 - 0.10):
                    k.pave(-a, -b - 0.018, z, a, -b, z + 0.07, "noyer", sans="y+", teinte=(0.95, 0.82, 0.66))
                for u in (-a, a - 0.07):
                    k.pave(u, -b - 0.018, z0 + 0.10, u + 0.07, -b, z1 - 0.10, "noyer", sans="y+ z- z+", teinte=(0.95, 0.82, 0.66))
    a, b, m = l / 2, e / 2 - 0.02, h * 0.56
    caisse(-a, -0.03, -b, b, 0, m, (1.0, 0.84, 0.62))
    caisse(0.03, a, -b + 0.05, b, 0, m * 0.9, (0.82, 0.70, 0.55))
    caisse(-a * 0.72, a * 0.10, -b + 0.12, b - 0.10, m, h, (0.92, 0.72, 0.50))


def affiches(l, e, h):
    """Une colonne d'affiches : socle, trois affiches, une couronne et son dôme de zinc."""
    r = l / 2
    k.tour([(r, 0), (r, 0.42), (r * 0.94, 0.48)], 16, "devanture", teinte=ARDOISE)
    k.tour([(r * 0.92, 0.48), (r * 0.92, h - 0.72)], 16, "enduit", teinte=(0.80, 0.72, 0.58))
    k.tour([(r * 0.94, h - 0.72), (r * 1.10, h - 0.66), (r * 1.10, h - 0.42), (r * 1.16, h - 0.38)], 16, "devanture", teinte=ARDOISE)
    k.tour([(r * 1.16, h - 0.38), (r * 0.80, h - 0.16), (r * 0.18, h - 0.03), (r * 0.05, h + 0.14), (0, h + 0.16)], 16, "zinc", teinte=(0.5, 0.5, 0.54))
    for i, t in enumerate(((0.62, 0.16, 0.10), (0.86, 0.62, 0.24), (0.16, 0.22, 0.36))):
        a = math.radians(-90 + i * 120)
        q = np.linspace(a - 0.80, a + 0.80, 7)
        for z0, z1, c, p in ((0.72, 2.30, t, 0.935), (1.05, 1.62, ECRU, 0.945), (1.85, 1.98, ECRU, 0.945)):
            u = q if p < 0.94 else np.linspace(a - 0.5, a + 0.5, 5)
            P = np.array([np.stack([r * p * np.cos(u), r * p * np.sin(u), np.full(len(u), z)], 1) for z in (z0, z1)])
            k.nappe(P, np.array([[(w, v) for w in np.linspace(0, 0.8, len(u))] for v in (0, z1 - z0)]), "ivoire", teinte=c)


# --- Ce que les trois quartiers ont en commun --------------------------------------------------------------------
def quartier(T):
    f, L = T.f, T.x1 - T.x0
    # Le sol : chaussée de la rue, trottoirs, passage et parvis de pavés.
    clair, pave, dalle = (0.92, 0.92, 0.95), (1.85, 1.80, 1.72), (0.80, 0.80, 0.82)
    T.sol(T.x0, T.x1, 17.5, 22.4, "pave", pave)
    for a, b in ((16.0, 17.5), (22.4, 23.5)):
        T.sol(T.x0, T.x1, a, b, "pierre", clair, 0.004)
    T.sol(T.x0, T.x1, 0.0, 1.8, "pierre", clair, 0.004)
    T.sol(T.x0, T.x1, 1.8, 12.0, "pave", pave)
    blocs = [s for s in T.plan.ici("immeuble") if 3.5 < s["y1"] - s["y0"] < 4.5 and s["x1"] - s["x0"] > 5]
    passage = (min(s["x1"] for s in blocs), max(s["x0"] for s in blocs))
    T.sol(*passage, 12.0, 16.0, "pave", (1.6, 1.56, 1.5))
    for a, b in ((T.x0, 0), (T.w, T.x1)):
        T.sol(a, b, 0, -T.prof, "pave", (1.45, 1.4, 1.34))
        T.sol(*((b - 0.7, b) if a < 0 else (a, a + 0.7)), 0, -T.prof, "pierre", dalle, 0.004)
    # Le pâté de maisons, vu du parvis puis de la rue ; ses deux flancs dans le passage.
    for g, s in enumerate(blocs):
        a, b = max(s["x0"], T.x0 + 0.4), min(s["x1"], T.x1 - 0.4)
        for loin, d in ((True, 16.0), (False, 12.0)):
            with T.face(a, b, d, loin):
                n, w = rangee(b - a, g * 2 + loin)
                for i in range(0, n, 2):
                    lanterne((i + 0.98) * w)
        x = s["x1"] if s["x0"] < passage[0] - 1 else s["x0"]
        y0, y1 = sorted((T.y(12), T.y(16)))
        with k.pose(x, y0 if x == passage[0] else y1, f, 90 if x == passage[0] else -90):
            pignon(4.0, 7.0)
            if g == 0:
                lanterne(2.0, 3.0)
    # L'autre côté de la rue, et les deux bouts.
    with T.face(T.x0 + 0.4, T.x1 - 0.4, 23.5, False):
        n, w = rangee(L - 0.8, 7)
        for i in range(1, n, 2):
            lanterne((i + 0.02) * w)
    for x, rot in ((T.x0 + 0.4, 90), (T.x1 - 0.4, -90)):
        long_ = 24 + T.prof
        bas = min(T.y(24), T.y(-T.prof))
        with k.pose(x, bas if rot > 0 else bas + long_, f, rot):
            rangee(long_, 11 if rot > 0 else 12, simple=True)
            for u in ((30, 44, 57) if (T.cote < 0) == (rot > 0) else (long_ - 30, long_ - 44, long_ - 57)):
                lanterne(u, 3.2)
    for a, b in ((T.x0 + 0.4, 0), (T.w, T.x1 - 0.4)):
        with T.face(a, b, -T.prof + 0.6, True):
            pignon(b - a, 7.0, (0.6, 0.57, 0.55))
    # Deux flancs du bâtiment, percés là où outside.ts met ses portes.
    looks = ("mur", "facade", "tunnel")
    for x, rot, plan in ((0, -90, 0.3), (T.w, 90, T.w - 0.3)):
        trous = [(p, q, 0, h) for p, q, bas, h in T.plan.passages("y", plan, 0, T.prof, looks, T.f) if h < 3 and bas < 0.1]
        haut = {"casino": 7.2, "metro": 7.3, "rue": 6.5}[T.nom]
        with k.pose(x, T.prof if rot < 0 else 0, f, rot):
            u = (lambda p, q: (T.prof - q, T.prof - p)) if rot < 0 else (lambda p, q: (p, q))
            t = [(*u(p, q), a, b) for p, q, a, b in trous]
            pignon(T.prof, haut, {"casino": (0.92, 0.80, 0.70), "metro": (0.80, 0.70, 0.64), "rue": (0.72, 0.70, 0.70)}[T.nom], t)
            for p, q, _, h in t:
                chambranle(p, q, h)
                lanterne(q + 0.9, 2.7)
    # Fourgon et voitures du dehors.
    dehors = [s for s in T.plan.ici("voiture", "fourgon") if not (0 < (s["x0"] + s["x1"]) / 2 < T.w and 0 < (s["y0"] + s["y1"]) / 2 < T.prof)]
    tout = T.plan.ici("voiture")
    with k.pose(0, 0, f):
        # Au milieu de la place, ce que le ciel et les façades y rendent : le flanc des objets reste lisible.
        for u in (0.3, 0.7):
            lampe(T.w * u, T.y(9.5), 4.5, 34, (0.80, 0.82, 1.0))
        for s in dehors:
            q = (s["x0"], s["y0"], s["x1"], s["y1"])
            R.fourgon(*q) if s["look"] == "fourgon" else R.voiture(*q, tout.index(s) + 1, tout.index(s) % 2 == 1)
        for f_, look in ((banc, "banc"), (borne, "borne"), (colis, "colis"), (affiches, "affiches")):
            for s in T.plan.ici(look):
                with k.pose((s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2):
                    f_(s["x1"] - s["x0"], s["y1"] - s["y0"], s["z1"] - s["z0"])
    # Au loin : des toits et des cheminées, quelques fenêtres.
    r = np.random.default_rng(77)
    for i in range(46):
        a = i / 46 * math.tau
        cx, cy = (T.x0 + T.x1) / 2, T.y(4)
        d = r.uniform(1.0, 1.35)
        x, y, w, h = cx + math.cos(a) * (L / 2 + 14) * d, cy + math.sin(a) * 46 * d, r.uniform(5, 10), r.uniform(9, 15)
        if T.x0 - 3 < x < T.x1 + 3 and min(T.y(27), T.y(-T.prof - 2)) < y < max(T.y(27), T.y(-T.prof - 2)):
            continue
        with k.pose(x, y, f, math.degrees(a) + 90):
            k.pave(-w / 2, -3, 4, w / 2, 3, h, "enduit", sans="z- z+ y-", teinte=(0.16, 0.17, 0.21))
            k.mail([(-w / 2, 3, h), (w / 2, 3, h), (w / 2, 0, h + 2.2), (-w / 2, 0, h + 2.2)], np.broadcast_to((0, 0.6, 0.8), (4, 3)), [(0, 0), (1, 0), (1, 1), (0, 1)], "zinc", [(0, 2, 1), (0, 3, 2)], (0.16, 0.18, 0.23))
            k.pave(w / 4, 0.4, h + 1.0, w / 4 + 0.7, 1.0, h + 3.2, "brique", sans="z-", teinte=(0.20, 0.17, 0.17))
            for j in range(3):
                if r.random() < 0.4:
                    with k.avec(lueur=0.22):
                        u = r.uniform(-w / 2 + 0.6, w / 2 - 1.2)
                        k.face((u + 0.6, 3.01, h - 2.4), -X, Z, 0.6, 0.95, "ivoire", (0.2, 0.3), teinte=(1.0, 0.70, 0.38))


# --- Les trois façades ---------------------------------------------------------------------------------------------
def portes_de(T):
    y = 0.3 if T.cote < 0 else T.prof - 0.3
    return [(p, q, h) for p, q, bas, h in T.plan.passages("x", y, 0, T.w, ("mur", "facade"), T.f) if h < 3 and bas < 0.1]


def baie(a, b, z0, z1, e=0.25, arc=False, verre=NUIT, lueur=0.0, store=0.0):
    """Une haute baie : tableau de pierre, vitrage sombre ou éclairé, menuiserie. `store` : la part qu'il couvre."""
    R.tableau(a, b, z0, z1, e, "pierre", (0.8, 0.78, 0.74), bas=True)
    with k.avec(lueur=lueur):
        carreau(a, b, z0, z1, e, verre)
    if store:
        carreau(a, b, z1 - (z1 - z0) * store, z1, e - 0.02, LIN, False)
        k.pave(a, e - 0.04, z1 - (z1 - z0) * store - 0.05, b, e - 0.018, z1 - (z1 - z0) * store, "noyer", sans="y+ x- x+")
    n = max(2, round((b - a) / 0.62))
    for i in range(n + 1):
        u = a + (b - a - 0.05) * i / n
        k.pave(u, e - 0.06, z0, u + 0.05, e, z1, "devanture", sans="y+ z- z+", teinte=(0.10, 0.09, 0.09))
    for z in np.linspace(z0, z1 - 0.05, 4):
        k.pave(a, e - 0.05, z, b, e, z + 0.05, "devanture", sans="y+ x- x+", teinte=(0.10, 0.09, 0.09))


def facade_casino(T):
    """Pierre blonde et pilastres, deux rangs de baies, une marquise à ampoules et l'enseigne. Le grand portail est fermé : on entre par les côtés."""
    H = 7.2
    portes = portes_de(T)
    with T.face(0, T.w, 0, True):
        baies = [(c - 1.0, c + 1.0) for c in (10.0, 14.0, 32.0, 36.0)]
        trous = [(p, q, 0, h) for p, q, h in portes] + [(a, b, 0.9, 3.0) for a, b in baies] + [(a, b, 4.1, 6.1) for a, b in baies] + [(20.2, 25.8, 0, 3.0)] + [(c - 0.9, c + 0.9, 4.1, 6.1) for c in (5.0, 41.0)]
        R.pan(0, T.w, 0, H, trous, "pierre", (1.05, 0.98, 0.86), pas=1.3)
        k.baguette(0, T.w, 3.42, 3.66, 0.12, feuille="pierre", dessus="pierre", pas=3, bouts=False)
        k.baguette(0, T.w, H - 0.50, H - 0.10, 0.24, feuille="pierre", dessus="pierre", pas=3, bouts=False)
        k.baguette(0, T.w, H - 0.10, H + 0.06, 0.36, feuille="zinc", dessus="zinc", pas=3)
        for u in (0.3, 2.9, 7.4, 12.0, 16.2, 18.9, 27.1, 29.8, 34.0, 38.6, 43.1, 45.7):
            k.baguette(u - 0.28, u + 0.28, 0, H - 0.5, 0.13, feuille="pierre", dessus="pierre", bouts=False, pas=2.0)
            k.baguette(u - 0.36, u + 0.36, 0, 0.5, 0.18, feuille="pierre", dessus="pierre", teinte=(0.8, 0.8, 0.8))
            k.baguette(u - 0.36, u + 0.36, H - 0.95, H - 0.5, 0.19, bande="oves")
        for i, (a, b) in enumerate(baies):
            baie(a, b, 0.9, 3.0, store=(0.55, 0.30, 0.40, 0.62)[i])
            baie(a, b, 4.1, 6.1, lueur=0.30 if i in (1, 2) else 0, verre=(1.0, 0.66, 0.32) if i in (1, 2) else NUIT)
            if i in (1, 2):
                lampe((a + b) / 2, -0.6, 5.0, 16)
        for c in (5.0, 41.0):
            baie(c - 0.9, c + 0.9, 4.1, 6.1, store=0.45)
        # Le portail, clos.
        R.tableau(20.2, 25.8, 0, 3.0, 0.40, "pierre", (0.8, 0.78, 0.74))
        for i in range(4):
            a = 20.2 + i * 1.4
            R.lambris(a + 0.03, a + 1.37, 0.05, 1.10, 0.36, LIE, 1.4)
            k.face((a + 0.03, 0.36, 1.10), X, Z, 1.34, 1.90, "devanture", (0.3, 0.3), teinte=LIE)
            carreau(a + 0.18, a + 1.22, 1.22, 2.84, 0.352, (0.16, 0.075, 0.03))
            for z in (1.2, 1.74, 2.28, 2.84):
                k.pave(a + 0.16, 0.33, z, a + 1.24, 0.352, z + 0.025, bande="poli", sans="y+")
            k.tube([(a + (1.22 if i % 2 == 0 else 0.18), 0.27, 0.95), (a + (1.22 if i % 2 == 0 else 0.18), 0.27, 1.55)], 0.022, 6)
        # La marquise : un plateau de zinc, un bandeau rouge, deux rangs d'ampoules.
        k.pave(18.9, -2.0, 3.40, 27.1, 0, 3.80, "devanture", sans="y+", teinte=LIE, pas=1.0)
        k.face((18.9, 0, 3.395), X, -Y, 8.2, 2.0, "ivoire", (0, 0), 1.0, teinte=(0.95, 0.86, 0.68))
        for z in (3.40, 3.76):
            k.baguette(18.86, 27.14, z, z + 0.05, 0.03, y=-2.0, bande="poli")
        with k.avec(lueur=1.0):
            for i in range(27):
                k.pave(19.05 + i * 0.3, -2.045, 3.55, 19.13 + i * 0.3, -2.0, 3.63, "ivoire", sans="y+", teinte=(1.0, 0.82, 0.52))
            for i in range(6):
                for j in range(2):
                    with k.pose(19.9 + i * 1.24, -0.55 - j * 0.9, 3.34):
                        k.tour([(0, -0.05), (0.07, -0.02), (0.08, 0.05)], 8, "ivoire", teinte=(1.0, 0.82, 0.52))
        for u in (20.5, 23.0, 25.5):
            lampe(u, -1.1, 3.1, 60)
        with k.pose(23.0, 0):
            texte("CASINO", 1.25, 4.25, y=-0.30, relief=0.14)
            for u in (-3.6, 3.6):
                k.tube([(u, 0, 5.9), (u, -1.85, 3.82)], 0.02, 5, "zinc", None, teinte=FER)
            lampe(0, -1.6, 5.0, 60)
        for p, q, h in portes:
            chambranle(p, q, h)
            lanterne(q + 0.75, 2.75)


def facade_metro(T):
    """Une gare de quartier : brique et pierre, de grandes arches vitrées, une horloge, le mot MÉTRO. Les arches sont grillées, on entre par les bouts."""
    H = 7.3
    portes = portes_de(T)
    with T.face(0, T.w, 0, True):
        arches = [(c - 1.7, c + 1.7) for c in (14.0, 21.0, 28.0, 35.0, 42.0) if not any(p - 0.6 < c + 1.7 and c - 1.7 < q + 0.6 for p, q, _ in portes)]
        trous = [(p, q, 0, h) for p, q, h in portes] + [(a, b, 0.45, 4.6) for a, b in arches]
        R.pan(0, T.w, 0, H, trous, "brique", (1.10, 0.95, 0.86), pas=1.4)
        k.baguette(0, T.w, 0, 0.45, 0.07, feuille="pierre", dessus="pierre", pas=3, bouts=False) if not portes else [k.baguette(a, b, 0, 0.45, 0.07, feuille="pierre", dessus="pierre", pas=3) for a, b in K.vides(0, T.w, [q[:2] for q in portes])]
        k.baguette(0, T.w, 5.35, 5.60, 0.14, feuille="pierre", dessus="pierre", pas=3, bouts=False)
        k.baguette(0, T.w, H - 0.35, H, 0.28, feuille="pierre", dessus="pierre", pas=3, bouts=False)
        for a, b in arches:
            baie(a, b, 0.45, 4.6, 0.35)
            for u in (a - 0.30, b):
                k.baguette(u, u + 0.30, 0.45, 4.6, 0.08, feuille="pierre", dessus="pierre", bouts=False)
            k.baguette(a - 0.36, b + 0.36, 4.6, 4.98, 0.12, feuille="pierre", dessus="pierre")
            k.pave((a + b) / 2 - 0.2, -0.17, 4.55, (a + b) / 2 + 0.2, 0, 5.05, "pierre", sans="y+")
            # Des grilles baissées.
            for i in range(17):
                u = a + 0.1 + i * 0.2
                k.pave(u, 0.10, 0.45, u + 0.022, 0.13, 4.55, "zinc", sans="y+ z- z+", teinte=(0.42, 0.42, 0.45))
            for z in (1.3, 2.9):
                k.pave(a, 0.09, z, b, 0.13, z + 0.05, "zinc", sans="y+ x- x+", teinte=(0.42, 0.42, 0.45))
        for u in (10.3, 17.5, 24.5, 31.5, 38.5, 45.7):
            k.baguette(u - 0.35, u + 0.35, 0.45, 5.35, 0.12, feuille="pierre", dessus="pierre", bouts=False, pas=2)
            lanterne(u, 3.0, 0.6)
        with k.pose(28.0, 0):
            k.pave(-4.2, -0.35, 5.75, 4.2, 0, 6.75, "devanture", sans="y+", teinte=ARDOISE, pas=1.5)
            texte("MÉTRO", 0.72, 5.90, y=-0.38, relief=0.06)
            lampe(0, -1.5, 6.1, 40)
            # L'horloge, au-dessus de la corniche.
            with k.pose(0, -0.10, 8.15, 0, (90, 0)):
                k.tour([(0.86, -0.25), (0.86, 0.10), (0.74, 0.14)], 28, "pierre")
                with k.avec(lueur=0.7):
                    k.tour([(0.74, 0.10), (0, 0.101)], 28, "ivoire", teinte=(1.0, 0.88, 0.66))
            for a, l, w in ((35, 0.42, 0.05), (160, 0.60, 0.035)):
                t = math.radians(a)
                n = np.array([math.cos(t), 0, -math.sin(t)])
                c, e = np.array([0, -0.22, 8.15]), np.array([math.sin(t), 0, math.cos(t)])
                q = [c - n * w, c + n * w, c + n * w * 0.4 + e * l, c - n * w * 0.4 + e * l]
                k.mail(q, np.broadcast_to((0, -1, 0), (4, 3)), [(0.3, 0.3)] * 4, "ivoire", [(0, 1, 2), (0, 2, 3)], (0.02, 0.02, 0.02))
        for p, q, h in portes:
            chambranle(p, q, h)
            lanterne(q + 0.75, 2.75)
            with k.pose((p + q) / 2, 0):
                texte("ACCÈS", 0.24, h + 0.36, y=-0.03, relief=0.02, lueur=0.5)


def facade_rue(T):
    """Le mur des cours, bas et percé de portes de livraison ; derrière, les toits des commerces."""
    portes = portes_de(T)
    with T.face(0, T.w, 0, True):
        u = lambda a, b: (T.w - b, T.w - a)
        P = [(*u(p, q), h) for p, q, h in portes]
        pignon(T.w, 5.0, (0.86, 0.80, 0.78), [(p, q, 0, h) for p, q, h in P])
        for x in np.arange(3.2, T.w - 1, 5.2):
            if not any(p - 0.6 < x < q + 0.6 for p, q, _ in P):
                k.baguette(x - 0.24, x + 0.24, 0.34, 4.84, 0.14, feuille="brique", dessus="brique", bouts=False, pas=2, teinte=(0.80, 0.74, 0.72))
        for i, x in enumerate((9.0, 22.0, 31.0, 43.0)):
            if not any(p - 1.6 < x < q + 1.6 for p, q, _ in P):
                k.face((x - 1.3, -0.02, 0.02), X, Z, 2.6, 2.7, "planche", (0, 0), teinte=((0.70, 0.36, 0.28), (0.52, 0.50, 0.48))[i % 2])
                for z in (0.3, 1.3, 2.3):
                    k.pave(x - 1.3, -0.05, z, x + 1.3, -0.02, z + 0.10, "noyer", sans="y+", teinte=(0.5, 0.44, 0.38))
        for p, q, h in P:
            chambranle(p, q, h)
            lanterne(q + 0.75, 2.75)
            with k.pose((p + q) / 2, 0):
                texte("LIVRAISONS", 0.20, h + 0.36, y=-0.03, relief=0.02, lueur=0.45)
        # Une lanterne au-dessus de chaque porte de cour : c'est elle qui montre les planches.
        for x in (4.0, 9.0, 22.0, 31.0, 43.0):
            if not any(p - 1.6 < x < q + 1.6 for p, q, _ in P):
                lanterne(x, 3.3)
        # Les toits des commerces, en retrait.
        for a, b, z, t in ((3, 12, 6.2, 0.5), (14, 22.5, 6.9, 0.42), (25, 33, 6.0, 0.5), (36, 45, 6.6, 0.44)):
            k.pave(a, 6, 4, b, 9, z, "zinc", sans="z- y+", teinte=(t, t, t * 1.1), pas=2)
            k.pave(a + 1.2, 6.6, z, a + 2.1, 7.5, z + 1.6, "brique", sans="z-", teinte=(0.5, 0.42, 0.40))


FACADES = {"casino": facade_casino, "metro": facade_metro, "rue": facade_rue}


# --- Assemblage --------------------------------------------------------------------------------------------------
def batit(nom):
    for q in (k.p, k.n, k.uv, k.lay, k.col, k.eff, k.tri, k.fin):
        q.clear()
    k.nb = 0
    for q in (LAMPES, CARREAUX, VERRES, RIDEAUX):
        q.clear()
    T = Terrain(nom)
    quartier(T)
    n = sum(map(len, k.fin))
    FACADES[nom](T)
    return fini(nom, n), T


def fini(nom, n=0):
    m = k.reuni()
    m["eff"] = m["eff"].copy()
    # Toute la lumière est cuite : le jeu lit la couleur de chaque sommet (`haut`).
    m["eff"][:, 1] = 1.0
    print(f"{nom} : {len(m['tri'])} triangles, {int((~m['fin']).sum())} au cran bas, dont la façade {len(m['tri']) - n} ; {len(LAMPES)} lampes")
    m["verre"] = np.zeros(len(m["p"]))
    for i in VERRES:
        m["verre"][i:i + 5] = 1.0
    return m


def portes():
    """Ce que le jeu pose dans les ouvertures (outdoors.ts), au milieu du passage, vu de dehors : le vantail d'une entrée, puis le rideau de fer de celle qui ne sert pas."""
    for q in (k.p, k.n, k.uv, k.lay, k.col, k.eff, k.tri, k.fin, LAMPES, CARREAUX, VERRES, RIDEAUX):
        q.clear()
    k.nb = 0
    L, H = 0.8, 2.3
    vantail(-L, L, H, 0.0, (0.62, 0.30, 0.15), 1.05)
    for u in (-0.45, 0.45):
        k.pave(u - 0.30, -0.02, 0.28, u + 0.30, 0, 0.86, "devanture", sans="y+", teinte=(0.72, 0.36, 0.18))
    for i in range(1, 8):
        u = -L + 0.16 + (2 * L - 0.32) * i / 8
        k.pave(u - 0.010, -0.036, 1.05, u + 0.010, -0.018, H - 0.16, "zinc", sans="y+ z- z+", teinte=(0.42, 0.42, 0.44))
    n = sum(map(len, k.tri))
    # À dix mètres de la porte le temps du calcul, sinon l'un ferait de l'ombre à l'autre ; la même place leur est rendue avant l'écriture.
    with k.pose(10):
        carreau(-L, L, 0.0, H, 0.0, TOLE, False, "zinc", couche=True)
        lames(-L, L, 0.1, H, 0.0)
        k.pave(-L, -0.05, 0, L, 0, 0.10, "zinc", sans="y+ z-", teinte=(0.5, 0.5, 0.52))
        k.pave(-0.09, -0.075, 0.02, 0.09, -0.05, 0.14, bande="mat", sans="y+")
        for u in (-L, L - 0.05):
            k.pave(u, -0.04, 0, u + 0.05, 0, H, "zinc", sans="y+ z-", teinte=(0.5, 0.5, 0.52))
    # La lampe du linteau et la lanterne d'à côté, telles que les façades les posent.
    LAMPES.extend([((x + u, y, z), force, AMBRE) for x in (0, 10) for u, y, z, force in ((0, -0.75, 2.35, 26), (1.55, -0.97, 2.77, 55))])
    m = fini("portes")
    m["secteurs"] = (np.arange(len(m["tri"])) >= n).astype(int)
    return m


def cuit(m, infos):
    """L'éclairage, rebonds compris, et les creux."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device, s.cycles.samples = "CYCLES", "CPU", 96
    s.cycles.max_bounces, s.cycles.sample_clamp_indirect = 3, 4
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    fond = s.world.node_tree.nodes["Background"].inputs
    fond[0].default_value, fond[1].default_value = (0.20, 0.27, 0.46, 1), 0.10
    me = bpy.data.meshes.new("d")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    me.normals_split_custom_set_from_vertices(m["n"].tolist())
    moyen = np.array([i["moyen"] for i in infos.values()])
    alb = np.clip(moyen[m["lay"]] * m["col"], 0, 0.9)
    a = me.color_attributes.new("alb", "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.concatenate([alb, np.ones((len(alb), 1))], 1).astype(np.float32).ravel())
    mat = bpy.data.materials.new("m")
    mat.use_nodes = True
    n = mat.node_tree
    col = n.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "alb"
    b = n.nodes["Principled BSDF"].inputs
    n.links.new(col.outputs["Color"], b["Base Color"])
    b["Roughness"].default_value, b["Specular IOR Level"].default_value = 1.0, 0.0
    me.materials.append(mat)
    o = bpy.data.objects.new("d", me)
    s.collection.objects.link(o)
    for p, force, t in LAMPES:
        l = bpy.data.lights.new("l", "POINT")
        l.energy, l.color, l.shadow_soft_size = force, t, 0.12
        q = bpy.data.objects.new("l", l)
        q.location = p
        s.collection.objects.link(q)
    lune = bpy.data.lights.new("lune", "SUN")
    lune.energy, lune.color, lune.angle = 0.16, (0.62, 0.74, 1.0), 0.05
    q = bpy.data.objects.new("lune", lune)
    q.rotation_euler = (math.radians(48), 0, math.radians(35))
    s.collection.objects.link(q)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    res = []
    for sorte in ("lum", "creux"):
        me.color_attributes.active_color = me.color_attributes.new(sorte, "FLOAT_COLOR", "POINT")
        t0 = time.time()
        if sorte == "lum":
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
        else:
            s.cycles.samples, s.world.light_settings.distance = 24, 0.9
            bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        v = np.empty(len(me.vertices) * 4, np.float32)
        me.color_attributes[sorte].data.foreach_get("color", v)
        res.append(v.reshape(-1, 4)[:, :3].astype(float))
        print(f"{sorte} : {time.time() - t0:.0f} s", flush=True)
    lum, creux = res[0], res[1][:, 0]
    # Les coins d'un carreau sont sous sa menuiserie : ils prennent la lumière du dedans, à peine assombrie.
    for i in CARREAUX:
        for v in (lum, creux):
            v[i:i + 4] = v[i + 4] * 0.8
    for i, j, c in RIDEAUX:
        lum[i:j] = lum[CARREAUX[c] + 4]
        creux[i:j] = np.maximum(creux[i:j], 0.6)
    # Un sommet pris sous une moulure est noir, et noircirait tout son carreau : il prend la lumière de ses voisins qu'on voit.
    cache = creux < 0.22
    A = np.concatenate([m["tri"][:, [0, 1]], m["tri"][:, [1, 2]], m["tri"][:, [2, 0]]])
    A = np.concatenate([A, A[:, ::-1]])
    for _ in range(4):
        bon = ~cache[A[:, 1]] & cache[A[:, 0]]
        n = np.bincount(A[bon, 0], minlength=len(creux))
        pris = n > 0
        for v in (lum[:, 0], lum[:, 1], lum[:, 2], creux):
            s_ = np.bincount(A[bon, 0], v[A[bon, 1]], minlength=len(creux))
            v[pris] = s_[pris] / n[pris]
        cache &= ~pris
    return lum, creux


if __name__ == "__main__":
    opt = K.opt
    if "portes" in opt or not any(o in LIEUX for o in opt):
        m = portes()
        if "--poids" not in opt:
            lum, creux = cuit(m, R.INFOS)
            m["p"][m["p"][:, 0] > 5, 0] -= 10
            Path("/atelier/models/dehors").mkdir(exist_ok=True)
            K.ecrit(m, creux, lum, m["verre"], Path("/atelier/models/dehors/portes.glb"), entier=True, secteurs=m["secteurs"])
    for nom in [o for o in opt if o in LIEUX] or ([] if "portes" in opt else LIEUX):
        m, T = batit(nom)
        maquette.demande(opt, m, "/atelier/images/rue.json")
        if "--poids" in opt:
            continue
        lum, creux = (np.full((len(m["p"]), 3), 0.2), np.ones(len(m["p"]))) if "--sans-cuisson" in opt else cuit(m, R.INFOS)
        Path("/atelier/models/dehors").mkdir(exist_ok=True)
        print("  lumière, du plus sombre au plus clair :", np.percentile(lum.max(1), [5, 25, 50, 75, 95, 99.5]).round(3))
        K.ecrit(m, creux, lum, m["verre"], Path(f"/atelier/models/dehors/{nom}.glb"), entier=True)
