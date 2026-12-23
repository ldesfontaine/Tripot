"""
Modelage. Repère de l'atelier, en mètres : x vers l'avant du modèle, y vers sa gauche, z vers le haut, le sol à
z = 0. L'export passe au repère du jeu (y vers le haut).

Un Modele est une liste de pièces fermées, chacune d'une seule peinture. Les arêtes sont biseautées et un peu
usées, puis `cuire` calcule les normales, l'ombre de contact et l'usure, sommet par sommet : pas de texture.
"""

import math
from contextlib import contextmanager

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

from .matieres import fil, nature
from .squelette import VERS_REPOS, ZERO

TAU = math.tau


def lineaire(c):
    """0xRRGGBB (sRGB) vers des composantes linéaires."""
    v = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


class Peinture:
    """Une couleur et sa matière. `lueur` : lumière émise (0 à 4) ; `teinte` : prend la couleur du joueur ;
    `brille` : 0 mat, 1 chrome ; `usure` : éclaircit les arêtes (0 à 1) ; `matiere` : nom du matériau exporté."""

    def __init__(self, c, lueur=0.0, teinte=0.0, brille=0.0, usure=0.3, bas=None, matiere=None):
        self.matiere = matiere or ("neon" if lueur > 0 else "mat")
        self.c, self.lueur, self.teinte, self.brille, self.usure, self.bas = lineaire(c), lueur, teinte, brille, usure, None if bas is None else lineaire(bas)

    def avec(self, **k):
        p = Peinture(0)
        p.__dict__.update(self.__dict__)
        for a, v in k.items():
            setattr(p, a, lineaire(v) if a in ("c", "bas") and v is not None else v)
        return p


def lisse(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def courbe(points, n, ferme=False):
    """n + 1 points d'une courbe de Catmull-Rom (n si fermée), à pas régulier."""
    p = np.array(points, float)
    k = len(p)
    if k == 2 and not ferme:
        return np.array([p[0] + (p[1] - p[0]) * i / n for i in range(n + 1)])
    tours = k if ferme else k - 1

    def en(u):
        i = min(int(u), tours - 1)
        t = u - i
        g = (lambda j: p[j % k]) if ferme else (lambda j: p[min(k - 1, max(0, j))])
        a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        if not ferme and i == 0:
            a = 2 * b - c
        if not ferme and i == k - 2:
            d = 2 * c - b
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)

    fin = np.array([en(u) for u in np.linspace(0, tours, 40 * tours + 1)])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fin, axis=0), axis=1))])
    pas = np.linspace(0, s[-1], n + 1)
    out = np.stack([np.interp(pas, s, fin[:, j]) for j in range(p.shape[1])], 1)
    return out[:-1] if ferme else out


def arrondis(profil, seg):
    """Profil dont les points (r, z, congé) sont arrondis. Rend les points et ceux qui sont dans un congé."""
    out, use = [], []
    n = len(profil)
    for i, q in enumerate(profil):
        b = q[2] if len(q) > 2 else 0
        p = np.array(q[:2], float)
        if b <= 0 or i in (0, n - 1):
            out.append(p), use.append(False)
            continue
        a, c = np.array(profil[i - 1][:2], float) - p, np.array(profil[i + 1][:2], float) - p
        la, lc = np.linalg.norm(a), np.linalg.norm(c)
        b = min(b, la * 0.48, lc * 0.48)
        u, v = p + a / la * b, p + c / lc * b
        for j in range(seg + 1):
            t = j / seg
            out.append((1 - t) ** 2 * u + 2 * t * (1 - t) * p + t * t * v)
            use.append(True)
    return out, use


class Section:
    """Tranche horizontale d'un volume : superellipse. `av`, `ar` : rayons avant et arrière ; `la` : côté."""

    def __init__(self, z, av, la, ar=None, n=2.3, x=0.0, y=0.0):
        self.v = np.array([z, av, la, av if ar is None else ar, n, x, y], float)


class Volume:
    """Suite de sections lissées : corps, tête, manche, chaussure."""

    def __init__(self, sections, fin=8):
        self.s = np.array([s.v for s in sections])
        self.t = np.linspace(0, 1, len(sections))
        k = len(sections) - 1
        self.c = courbe_libre(self.s, k * fin)
        self.u = np.linspace(0, 1, len(self.c))

    def section(self, t):
        return np.array([np.interp(t, self.u, self.c[:, j]) for j in range(7)])

    def en_z(self, z):
        """Paramètre de la tranche à la hauteur z."""
        o = np.argsort(self.c[:, 0])
        return float(np.interp(z, self.c[o, 0], self.u[o]))

    def point(self, t, a, dehors=0.0):
        z, av, la, ar, n, x, y = self.section(t)
        c, s = math.cos(a), math.sin(a)
        r = av if c > 0 else ar
        e = 2 / max(1.2, n)
        return Vector((x + (r + dehors) * math.copysign(abs(c) ** e, c), y + (la + dehors) * math.copysign(abs(s) ** e, s), z))


def courbe_libre(p, n):
    """Catmull-Rom à pas de paramètre constant (les sections gardent leur place)."""
    k = len(p)
    out = []
    for i in range(n + 1):
        u = i / n * (k - 1)
        j = min(int(u), k - 2)
        t = u - j
        b, c = p[j], p[j + 1]
        a = p[j - 1] if j > 0 else 2 * b - c
        d = p[j + 2] if j + 2 < k else 2 * c - b
        v = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)
        lo, hi = np.minimum(b, c), np.maximum(b, c)
        m = (hi - lo) * 0.25 + 1e-6
        out.append(np.clip(v, lo - m, hi + m))
    return np.array(out)


class Piece:
    __slots__ = ("v", "f", "n", "c", "fx", "w", "creux", "tri", "vi", "mat", "nature")


class Modele:
    """`q` : 0 pour les crans haut et moyen, 1 pour le cran bas (moins de segments, petits détails absents)."""

    def __init__(self, q=0, ombre=0.5, sol=True):
        self.q, self.portee, self.sol = q, ombre, sol
        self.pieces = []
        self.pile = [Matrix()]
        self.os = None
        # Force de l'ombre de contact : baisse sur un visage, qui doit rester lisible.
        self.creux = 1.0
        self.points = {}

    # --- Repères ---------------------------------------------------------------------------------------

    @contextmanager
    def pose(self, at=(0, 0, 0), rot=(0, 0, 0), ech=1.0):
        self.pile.append(self.pile[-1] @ matrice(at, rot, ech))
        yield self
        self.pile.pop()

    @contextmanager
    def lie(self, os):
        """Attache les pièces à un os, ou à plusieurs : nom, ou fonction (point) -> {os: poids}."""
        avant, self.os = self.os, os
        yield self
        self.os = avant

    def repere(self, nom, at, vers=(1, 0, 0)):
        """Nomme un point du repère courant, attaché à l'os courant : bout d'une arme, d'une lampe."""
        m = self.pile[-1]
        self.points[nom] = (self.os, m @ Vector(at) - ZERO[self.os], (m.to_3x3() @ Vector(vers)).normalized())

    @contextmanager
    def eclaire(self, k):
        avant, self.creux = self.creux, k
        yield self
        self.creux = avant

    @property
    def fin(self):
        return self.q == 0

    def seg(self, n, mini=6):
        n = n if self.fin else max(mini, round(n * 0.55))
        return n + n % 2

    # --- Volumes ---------------------------------------------------------------------------------------

    def boite(self, dx, dy, dz, p, at=(0, 0, 0), rot=(0, 0, 0), b=None, haut=None, seg=None, bombe=0.0, pied=False, sans=""):
        """Boîte biseautée centrée (ou posée sur `at` si `pied`). `haut` : échelle (x, y) du dessus.
        `sans` : faces jamais vues, à ne pas dessiner, parmi « x- x+ y- y+ z- z+ »."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            k = haut if haut and v.co.z > 0 else (1, 1)
            v.co = Vector((v.co.x * dx * k[0], v.co.y * dy * k[1], v.co.z * dz + (dz / 2 if pied else 0)))
        b = min(dx, dy, dz) * 0.16 if b is None else min(b, min(dx, dy, dz) * 0.49)
        if not self.fin and min(dx, dy, dz) < 0.12:
            b = 0
        use = biseaute(bm, b, seg or 1) if b > 0 else set()
        if bombe:
            gonfle(bm, bombe, (dx, dy, dz), pied)
        if sans:
            bm.normal_update()
            axes = {a: Vector([(1 if a[1] == "+" else -1) if "xyz"[i] == a[0] else 0 for i in range(3)]) for a in sans.split()}
            morts = [f for f in bm.faces if f not in use and any(f.normal.dot(v) > 0.95 for v in axes.values())]
            bmesh.ops.delete(bm, geom=morts, context="FACES")
            use &= set(bm.faces)
        return self.ajoute(bm, p, at, rot, use=use, ouvert=bool(sans))

    def cyl(self, r, h, p, at=(0, 0, 0), rot=(0, 0, 0), r2=None, seg=20, b=None, creux=None):
        """Cylindre ou tronc de cône posé sur `at`, bords arrondis. `creux` : épaisseur, pour un tube ouvert."""
        r2 = r if r2 is None else r2
        b = min(r, r2, h / 2) * 0.18 if b is None else b
        if creux:
            q = [(r - creux, 0, 0), (r, 0, b), (r2, h, b), (r2 - creux, h, 0), (r - creux, 0, 0)]
            return self.tour(q, p, at, rot, seg, anneau=True)
        return self.tour([(0, 0), (r, 0, b), (r2, h, b), (0, h)], p, at, rot, seg)

    def tour(self, profil, p, at=(0, 0, 0), rot=(0, 0, 0), seg=24, ech=1.0, lisse=38, anneau=False, ouvert=False):
        """Pièce tournée autour de z. `profil` : [(rayon, z[, congé])], de bas en haut côté dehors."""
        pts, doux = arrondis(profil, 2 if self.fin and max((q[2] for q in profil if len(q) > 2), default=0) > 0.015 else 1)
        n = self.seg(seg)
        bm = bmesh.new()
        rangs = []
        for r, z in pts:
            rangs.append([bm.verts.new((0, 0, z))] * n if r < 1e-6 else [bm.verts.new((r * math.cos(TAU * j / n), r * math.sin(TAU * j / n), z)) for j in range(n)])
        if anneau:
            rangs[-1] = rangs[0]
        use = set()
        for i in range(len(rangs) - 1):
            for j in range(n):
                k = (j + 1) % n
                q = list(dict.fromkeys([rangs[i][j], rangs[i][k], rangs[i + 1][k], rangs[i + 1][j]]))
                if len(q) > 2:
                    f = bm.faces.new(q)
                    if doux[i] and doux[i + 1]:
                        use.add(f)
        orphelins(bm)
        return self.ajoute(bm, p, at, rot, ech, lisse=lisse, use=use, ouvert=ouvert)

    def boule(self, r, p, at=(0, 0, 0), rot=(0, 0, 0), ech=1.0, seg=20, coupe=None):
        """Sphère ; `coupe` : (bas, haut) en fraction du rayon, pour une calotte fermée."""
        lo, hi = coupe or (-1, 1)
        n = max(3, self.seg(seg) // 2)
        a0, a1 = math.asin(lo), math.asin(hi)
        q = [(r * math.cos(a0 + (a1 - a0) * i / n), r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
        q = [(0 if c < 1e-6 else c, z) for c, z in q]
        if q[0][0] > 0:
            q.insert(0, (0, q[0][1]))
        if q[-1][0] > 0:
            q.append((0, q[-1][1]))
        return self.tour(q, p, at, rot, seg, ech, lisse=50)

    def tore(self, r, t, p, at=(0, 0, 0), rot=(0, 0, 0), seg=28, rond=8, ech=1.0, arc=None):
        """Anneau couché ; `arc` : (début, fin) en degrés pour un morceau."""
        a0, a1 = arc or (0, 360)
        k = max(3, round(self.seg(seg) * abs(a1 - a0) / 360))
        pts = [(r * math.cos(math.radians(a0 + (a1 - a0) * i / k)), r * math.sin(math.radians(a0 + (a1 - a0) * i / k)), 0) for i in range(k + (1 if arc else 0))]
        return self.tube(pts, t, p, at, rot, rond=rond, ferme=arc is None, brut=True, ech=ech)

    def tube(self, points, r, p, at=(0, 0, 0), rot=(0, 0, 0), pas=None, rond=8, ferme=False, brut=False, ech=1.0, plat=1.0):
        """Tube le long d'une courbe. `r` : rayon ou fonction de 0..1. `plat` : aplatit la coupe (sangle)."""
        pas = pas or max(2, (len(points) - 1) * 4)
        c = np.array(points, float) if brut else courbe(points, pas if self.fin else max(len(points) - 1, round(pas * 0.6)), ferme)
        k = len(c)
        rond = rond if self.fin else max(4, round(rond * 0.6))
        rayon = r if callable(r) else (lambda t: r)
        d = [Vector((c[(i + 1) % k] if ferme else c[min(k - 1, i + 1)]) - (c[i - 1] if ferme or i else c[0])).normalized() for i in range(k)]
        ref = Vector((0, 0, 1)) if abs(d[0].z) < 0.9 else Vector((1, 0, 0))
        u = (ref - d[0] * ref.dot(d[0])).normalized()
        bm = bmesh.new()
        rangs = []
        for i in range(k):
            u = (u - d[i] * u.dot(d[i])).normalized()
            w = d[i].cross(u)
            q = max(1e-4, rayon(i / max(1, k - 1)))
            rangs.append([bm.verts.new(Vector(c[i]) + (u * math.cos(TAU * j / rond) * plat + w * math.sin(TAU * j / rond)) * q) for j in range(rond)])
        for i in range(k if ferme else k - 1):
            for j in range(rond):
                bm.faces.new([rangs[i][j], rangs[i][(j + 1) % rond], rangs[(i + 1) % k][(j + 1) % rond], rangs[(i + 1) % k][j]])
        if not ferme:
            bm.faces.new(rangs[0][::-1])
            bm.faces.new(rangs[-1])
        return self.ajoute(bm, p, at, rot, ech, lisse=60)

    def plaque(self, contour, e, p, at=(0, 0, 0), rot=(0, 0, 0), b=None, seg=None):
        """Contour (x, y) extrudé vers le haut sur l'épaisseur e, arêtes biseautées."""
        bm = bmesh.new()
        bas = [bm.verts.new((x, y, 0)) for x, y in contour]
        haut = [bm.verts.new((x, y, e)) for x, y in contour]
        bm.faces.new(bas[::-1])
        bm.faces.new(haut)
        for i in range(len(bas)):
            j = (i + 1) % len(bas)
            bm.faces.new([bas[i], bas[j], haut[j], haut[i]])
        b = (e * 0.2 if b is None else b) if self.fin or e > 0.07 else 0
        plats = {x for f in list(bm.faces)[:2] for x in f.edges}
        use = biseaute(bm, b, seg or 1, plats) if b > 0 else set()
        return self.ajoute(bm, p, at, rot, use=use)

    def volume(self, vol, p, tranches=10, tour=16, at=(0, 0, 0), rot=(0, 0, 0), bouts=(0.0, 0.0), t0=0.0, t1=1.0, ech=1.0, dehors=0.0):
        """Peau d'un Volume. `bouts` : hauteur des dômes en bas et en haut (0 : bout plat)."""
        n = self.seg(tour, 8)
        k = tranches if self.fin else max(2, round(tranches * 0.6))
        bm = bmesh.new()
        rangs = [[bm.verts.new(vol.point(t0 + (t1 - t0) * i / k, TAU * j / n, dehors)) for j in range(n)] for i in range(k + 1)]
        for bout, (h, i, sens) in enumerate(((bouts[0], 0, -1), (bouts[1], -1, 1))):
            base = [v.co.copy() for v in rangs[i]]
            c = sum(base, Vector()) / n
            z = vol.section(t1)[0] - vol.section(t0)[0]
            sens = math.copysign(1, z) * sens
            suite = []
            if h > 0:
                for a in ((0.45, 0.8, 1.15) if self.fin else (0.75,)):
                    suite.append([bm.verts.new(c + (v - c) * math.cos(a) + Vector((0, 0, sens * h * math.sin(a)))) for v in base])
            pole = bm.verts.new(c + Vector((0, 0, sens * h)))
            suite.append([pole] * n)
            rangs = rangs + suite if bout else suite[::-1] + rangs
        for a, c in zip(rangs, rangs[1:]):
            for j in range(n):
                i = (j + 1) % n
                q = list(dict.fromkeys([a[j], a[i], c[i], c[j]]))
                if len(q) > 2:
                    bm.faces.new(q)
        return self.ajoute(bm, p, at, rot, ech, lisse=55)

    def applique(self, vol, p, a0, a1, z0, z1, e=0.006, n=2.6, nu=8, nv=4):
        """Pièce collée sur la peau d'un Volume, de forme ovale : ouverture de cagoule, écusson, poche."""
        nu, nv = (nu, nv) if self.fin else (max(4, nu // 2), max(2, nv // 2))
        # Au cran bas, la peau a moins de facettes : on colle un peu plus haut pour ne pas passer dessous.
        e = e if self.fin else e + 0.006
        bm = bmesh.new()
        dessus, bas = [], {}
        for i in range(nu + 1):
            for j in range(nv + 1):
                u, v = i / nu * 2 - 1, j / nv * 2 - 1
                # Carré vers superellipse : les coins s'arrondissent.
                k = max(abs(u), abs(v)) / max(1e-9, (abs(u) ** n + abs(v) ** n) ** (1 / n))
                u, v = u * k, v * k
                t = vol.en_z((z0 + z1) / 2 + v * (z1 - z0) / 2)
                a = (a0 + a1) / 2 + u * (a1 - a0) / 2
                bord = max(abs(i / nu * 2 - 1), abs(j / nv * 2 - 1)) > 0.999
                dessus.append(bm.verts.new(vol.point(t, a, e * (0.25 if bord else 1))))
                if bord:
                    bas[len(dessus) - 1] = bm.verts.new(vol.point(t, a, -0.006))
        m = nv + 1
        for i in range(nu):
            for j in range(nv):
                q = [i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1]
                bm.faces.new([dessus[x] for x in q])
        tour = [i * m for i in range(nu + 1)] + [nu * m + j for j in range(1, m)] + [i * m + nv for i in range(nu - 1, -1, -1)] + [j for j in range(nv - 1, 0, -1)]
        for a, b in zip(tour, tour[1:] + tour[:1]):
            bm.faces.new([bas[a], bas[b], dessus[b], dessus[a]])
        # Le dessous, collé à la peau, n'est pas dessiné.
        return self.ajoute(bm, p, lisse=70, ouvert=True)

    def coque(self, vol, ouvre, p, e=0.012, z0=0.0, z1=1.0, tranches=12, tour=18, ts=None):
        """Enveloppe ouverte devant (capuche, col) : `ouvre(t)` donne le demi-angle de l'ouverture."""
        n, k = self.seg(tour, 10), tranches if self.fin else max(5, round(tranches * 0.6))
        bm = bmesh.new()
        ts = ts or [z0 + (z1 - z0) * i / k for i in range(k + 1)]
        k = len(ts) - 1
        grille = lambda d: [[bm.verts.new(vol.point(t, ouvre(t) + (TAU - 2 * ouvre(t)) * j / n, d)) for j in range(n + 1)] for t in ts]
        dehors, dedans = grille(0.0), grille(-e)
        for i in range(k):
            for j in range(n):
                bm.faces.new([dehors[i][j], dehors[i][j + 1], dehors[i + 1][j + 1], dehors[i + 1][j]])
                # La doublure ne se voit que près de l'ouverture.
                if min(j, n - 1 - j) < 3 or i < k * 0.3:
                    bm.faces.new([dedans[i][j], dedans[i + 1][j], dedans[i + 1][j + 1], dedans[i][j + 1]])
        if ouvre(ts[-1]) < 0.01:
            bm.faces.new(dehors[k][:-1])
        contour = [(0, j) for j in range(n + 1)] + [(i, n) for i in range(1, k + 1)] + [(k, j) for j in range(n - 1, -1, -1)] + [(i, 0) for i in range(k - 1, 0, -1)]
        for (a, b), (c, d) in zip(contour, contour[1:] + contour[:1]):
            bm.faces.new([dehors[c][d], dehors[a][b], dedans[a][b], dedans[c][d]])
        orphelins(bm)
        return self.ajoute(bm, p, lisse=60, ouvert=True)

    def argile(self, formes, p, k=0.02, pas=0.009, triangles=900, at=(0, 0, 0), rot=(0, 0, 0), ech=1.0):
        """Volumes fondus entre eux, comme de la pâte à modeler. Formes : ("e", centre, rayons[, rot]) ellipsoïde,
        ("c", a, b, ra, rb) fuseau ; « creuse » en dernier retire la forme. `k` : fondu.
        Rend le champ, pour poser des détails sur la peau."""
        import bpy
        import openvdb

        champ = Champ(formes, k)
        lo, hi = champ.bornes(pas * 3)
        n = np.ceil((hi - lo) / pas).astype(int) + 1
        axes = [lo[i] + pas * np.arange(n[i]) for i in range(3)]
        g = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3)
        d = np.concatenate([champ(q) for q in np.array_split(g, max(1, len(g) // 200000))]).reshape(n)
        grille = openvdb.FloatGrid(1.0)
        grille.copyFromArray(np.clip(d, -1, 1).astype(np.float32))
        pts, quads = grille.convertToQuads(isovalue=0.0)
        pts = lo + pts * pas
        for _ in range(3):
            pts = pts - champ(pts)[:, None] * champ.gradient(pts)
        me = bpy.data.meshes.new("argile")
        me.from_pydata(pts.tolist(), [], quads.tolist())
        o = bpy.data.objects.new("argile", me)
        bpy.context.collection.objects.link(o)
        r = o.modifiers.new("allege", "DECIMATE")
        voulu = triangles if self.fin else triangles * 0.21
        r.ratio = min(1.0, voulu / (len(quads) * 2))
        r.use_symmetry = False
        bm = bmesh.new()
        bm.from_object(o, bpy.context.evaluated_depsgraph_get())
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        self.ajoute(bm, p, at, rot, ech, lisse=180, normale=lambda v: Vector(champ.gradient(np.array([v]))[0]))
        return champ

    # --- Assemblage ------------------------------------------------------------------------------------

    def ajoute(self, bm, p, at=(0, 0, 0), rot=(0, 0, 0), ech=1.0, lisse=38, use=frozenset(), ouvert=False, normale=None, nuance=None):
        """`p` : une Peinture, ou une fonction (centre de la face, dans le repère de la pièce) -> Peinture.
        `normale` : fonction (point) -> normale exacte, pour les formes lisses.
        `nuance` : fonction (point) -> couleur linéaire, sommet par sommet, pour un dégradé."""
        m = self.pile[-1] @ matrice(at, rot, ech)
        if not ouvert and bm.calc_volume(signed=True) * m.determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        # Les poids se lisent dans le repère où la pièce est posée, avant la pose de repos.
        local = matrice(at, rot, ech)
        peint = {f: p(f.calc_center_median()) for f in bm.faces} if callable(p) else None
        bm.verts.ensure_lookup_table()
        bm.verts.index_update()
        poids = [self.os if isinstance(self.os, str) else self.os(self.pile[-1] @ (local @ v.co)) if self.os else None for v in bm.verts]
        exacte = [(m.to_3x3().inverted().transposed() @ normale(v.co)).normalized() for v in bm.verts] if normale else None
        teintes = [np.array(nuance(v.co)) for v in bm.verts] if nuance else None
        bm.transform(m)
        if self.os:
            for v, w in zip(bm.verts, poids):
                w = {w: 1.0} if isinstance(w, str) else w
                q = Vector()
                for o, k in w.items():
                    q += (VERS_REPOS[o] @ v.co) * k
                v.co = q / sum(w.values())
        bm.normal_update()
        cos = math.cos(math.radians(lisse))
        pos, nor, col, fx, vi, faces = [], [], [], [], [], []
        zs = [v.co.z for v in bm.verts]
        z0, z1 = min(zs), max(zs)
        aires = {f: f.calc_area() for f in bm.faces}
        tris = []
        mats = []
        for f in bm.faces:
            p = peint[f] if peint else p
            base, clair = p.c, np.clip(p.c * 1.7 + 0.05, 0, 1)
            k = p.usure if f in use else 0
            for l in f.loops:
                v = l.vert
                n = Vector()
                for g in v.link_faces:
                    if g is f or g.normal.dot(f.normal) > cos:
                        n += g.normal * aires[g]
                n = exacte[v.index] if exacte else n.normalized() if n.length > 1e-12 else f.normal
                c = base * (1 - k) + clair * k
                if p.bas is not None:
                    t = (v.co.z - z0) / max(1e-6, z1 - z0)
                    c = p.bas * (1 - t) + c * t
                if teintes:
                    c = teintes[v.index]
                pos.append(v.co[:]), nor.append(n[:]), col.append(c), fx.append((p.lueur, p.teinte, p.brille)), vi.append(v.index), mats.append(p.matiere)
        k = 0
        rangs = {}
        for f in bm.faces:
            for l in f.loops:
                rangs[l] = k
                k += 1
        for t in bm.calc_loop_triangles():
            tris.append([rangs[l] for l in t])
        q = Piece()
        q.v, q.n, q.c, q.fx, q.tri, q.vi = np.array(pos), np.array(nor), np.array(col), np.array(fx, float), np.array(tris), np.array(vi)
        q.mat = np.array(mats)
        q.nature = nature(q.c, q.fx[:, 0].max()) * 4 + fil(q.v)
        q.w = [poids[i] for i in vi]
        q.creux = self.creux
        self.pieces.append(q)
        bm.free()
        return q

    # --- Cuisson ---------------------------------------------------------------------------------------

    def cuire(self, rayons=48, force=0.85):
        """Ombre de contact : combien de ciel voit chaque sommet. Les creux tirent vers le violet."""
        pos = np.concatenate([q.v for q in self.pieces])
        dec = np.cumsum([0] + [len(q.v) for q in self.pieces])
        tri = np.concatenate([q.tri + d for q, d in zip(self.pieces, dec)])
        arbre = BVHTree.FromPolygons([Vector(v) for v in pos], tri.tolist(), all_triangles=True)
        phi = math.pi * (3 - math.sqrt(5))
        rose = []
        for i in range(rayons):
            r = math.sqrt((i + 0.5) / rayons)
            rose.append((r * math.cos(phi * i), r * math.sin(phi * i), math.sqrt(1 - r * r)))
        for q in self.pieces:
            vus = {}
            ao = np.ones(len(q.v))
            for i in range(len(q.v)):
                cle = (q.vi[i], *np.round(q.n[i], 1))
                if cle not in vus:
                    vus[cle] = self.ciel(arbre, Vector(q.v[i]), Vector(q.n[i]), rose)
                ao[i] = vus[cle]
            for t in q.tri:
                a = ao[t]
                if np.isnan(a).any():
                    ao[t] = np.where(np.isnan(a), 1.0 if np.isnan(a).all() else np.nanmean(a), a)
            sombre = np.array([0.30, 0.24, 0.30])
            k = (1 - ao[:, None]) * force * q.creux * (1 - np.clip(q.fx[:, :1] / 1.2, 0, 0.8))
            q.c = q.c * (1 - k) + q.c * sombre * k
        return self

    def ciel(self, arbre, o, n, rose):
        a = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
        u = n.cross(a).normalized()
        w = n.cross(u)
        o = o + n * 0.0025
        cache = dedans = 0
        for x, y, z in rose:
            d = u * x + w * y + n * z
            p, m, _, l = arbre.ray_cast(o, d, self.portee)
            if p is not None:
                if m.dot(d) > 0:
                    dedans += 1
                    if dedans > len(rose) * 0.4:
                        return math.nan
                    continue
                cache += (1 - l / self.portee) ** 0.6
            elif self.sol and d.z < 0 and -o.z / d.z < self.portee:
                cache += (1 - max(0, -o.z / d.z) / self.portee) * 0.75
        return 1 - cache / len(rose)

    @property
    def triangles(self):
        return sum(len(q.tri) for q in self.pieces)


class Champ:
    """Distance signée à un assemblage de formes fondues."""

    def __init__(self, formes, k):
        self.k, self.f = k, []
        for f in formes:
            creuse = f[-1] == "creuse"
            f = f[:-1] if creuse else f
            if f[0] == "e":
                inv = np.array(Euler([math.radians(a) for a in (f[3] if len(f) > 3 else (0, 0, 0))], "XYZ").to_matrix().inverted())
                self.f.append(("e", np.array(f[1], float), np.array(f[2], float), inv, creuse))
            else:
                self.f.append(("c", np.array(f[1], float), np.array(f[2], float), (f[3], f[4]), creuse))

    def bornes(self, marge):
        pts = []
        for t, a, b, x, creuse in self.f:
            if creuse:
                continue
            pts += [a - b.max(), a + b.max()] if t == "e" else [np.minimum(a, b) - max(x), np.maximum(a, b) + max(x)]
        return np.min(pts, 0) - marge, np.max(pts, 0) + marge

    def __call__(self, p):
        d = np.full(len(p), 9.0)
        for t, a, b, x, creuse in self.f:
            if t == "e":
                q = (p - a) @ x.T
                k0, k1 = np.linalg.norm(q / b, axis=1), np.linalg.norm(q / (b * b), axis=1)
                e = np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -b.min())
            else:
                u = b - a
                h = np.clip(((p - a) @ u) / (u @ u), 0, 1)
                e = np.linalg.norm(p - a - h[:, None] * u, axis=1) - (x[0] + (x[1] - x[0]) * h)
            if creuse:
                h = np.clip(0.5 - 0.5 * (d + e) / (self.k * 0.5), 0, 1)
                d = d * (1 - h) - e * h + self.k * 0.5 * h * (1 - h)
            else:
                h = np.clip(0.5 + 0.5 * (d - e) / self.k, 0, 1)
                d = d * (1 - h) + e * h - self.k * h * (1 - h)
        return d

    def surface(self, x, y, z):
        """Point de la peau le plus proche, et sa normale."""
        p = np.array([[x, y, z]], float)
        for _ in range(12):
            p = p - self(p)[:, None] * self.gradient(p)
        return Vector(p[0]), Vector(self.gradient(p)[0])

    def gradient(self, p, h=0.0015):
        g = np.stack([self(p + v) - self(p - v) for v in np.eye(3) * h], 1)
        return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def matrice(at, rot, ech):
    s = (ech, ech, ech) if isinstance(ech, (int, float)) else ech
    return Matrix.Translation(at) @ Euler([math.radians(a) for a in rot], "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*s, 1))


def biseaute(bm, b, seg, aretes=None):
    r = bmesh.ops.bevel(bm, geom=list(aretes or bm.edges), offset=b, offset_type="OFFSET", segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    return set(r["faces"])


def orphelins(bm):
    for v in [v for v in bm.verts if not v.link_faces]:
        bm.verts.remove(v)


def gonfle(bm, k, d, pied):
    """Bombe une boîte : subdivise, puis pousse le milieu des faces. Coussins, sacs, carrosseries."""
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > max(d) * 0.3], cuts=2, use_grid_fill=True)
    c = Vector((0, 0, d[2] / 2 if pied else 0))
    for v in bm.verts:
        q = v.co - c
        u = [min(1, abs(q[i]) / (d[i] / 2)) for i in range(3)]
        for i in range(3):
            o = [u[j] for j in range(3) if j != i]
            q[i] += math.copysign(k * u[i] * (1 - o[0] ** 2) * (1 - o[1] ** 2), q[i])
        v.co = c + q


def superellipse(a, b, n=4.0, k=32):
    """Contour (x, y) entre l'ovale (n = 2) et le rectangle arrondi."""
    out = []
    for i in range(k):
        c, s = math.cos(TAU * i / k), math.sin(TAU * i / k)
        out.append((a * math.copysign(abs(c) ** (2 / n), c), b * math.copysign(abs(s) ** (2 / n), s)))
    return out


def etoile(r, creux=0.45, n=5, a=90):
    return [((r if i % 2 == 0 else r * creux) * math.cos(math.radians(a + 180 * i / n)), (r if i % 2 == 0 else r * creux) * math.sin(math.radians(a + 180 * i / n))) for i in range(n * 2)]
