"""
Ce qui se pose sur un vêtement : ceintures, sangles, cols, poches, coutures. Chaque pièce rend son détail (objets Blender) et
sa version légère (points, uv en mètres, triangles, poids), pour que les deux tombent toujours au même endroit.
"""

import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

import usine as U

TAU = math.tau


class Surface:
    """Une surface où se poser : le point le plus proche, un rayon, et les poids du squelette."""

    def __init__(self, v, f, w):
        self.v, self.w = np.asarray(v, float), w
        self.b = BVHTree.FromPolygons([tuple(p) for p in self.v], [list(map(int, x)) for x in f])
        self.k = None

    def pres(self, p, vers=None):
        q, n, _, _ = self.b.find_nearest(Vector(p))
        return np.array(q), np.array(n)

    def rayon(self, o, d, loin=2.0):
        q, n, _, _ = self.b.ray_cast(Vector(o), Vector(d), loin)
        return None if q is None else (np.array(q), np.array(n))

    def poids(self, pts, n=6):
        if self.k is None:
            self.k = KDTree(len(self.v))
            for i, p in enumerate(self.v):
                self.k.insert(p, i)
            self.k.balance()
        out = np.zeros((len(pts), self.w.shape[1]))
        for i, p in enumerate(pts):
            for _, j, d in self.k.find_n(p, n):
                out[i] += self.w[j] / (d + 0.004)
        return out / out.sum(1, keepdims=True)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def doux(a, s, ferme=True):
    """Lissage gaussien d'une courbe échantillonnée."""
    if s <= 0:
        return a
    n = int(s * 3) + 1
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / s) ** 2)
    k /= k.sum()
    b = np.concatenate([a[-n:], a, a[:n]]) if ferme else np.concatenate([np.repeat(a[:1], n, 0), a, np.repeat(a[-1:], n, 0)])
    return np.stack([np.convolve(b[:, c], k, "valid") for c in range(a.shape[1])], 1)


def tour_de(surfaces, centre, u, v, n=160, a0=0.0, a1=TAU, flou=4, loin=0.6):
    """Contour vu de `centre` dans le plan (u, v) : le point le plus éloigné des surfaces dans chaque direction, tendu puis lissé."""
    centre, u, v = np.asarray(centre, float), unit(u), unit(v)
    ferme = abs(a1 - a0 - TAU) < 1e-6
    a = np.linspace(a0, a1, n, endpoint=not ferme)
    r = np.zeros(n)
    for i, x in enumerate(a):
        d = math.cos(x) * u + math.sin(x) * v
        for s in surfaces:
            h = s.rayon(centre + d * loin, -d, loin)
            if h:
                r[i] = max(r[i], (h[0] - centre) @ d)
    p = np.stack([r * np.cos(a), r * np.sin(a)], 1)
    if ferme:
        # Une sangle ne suit pas les creux : enveloppe convexe.
        from mathutils.geometry import convex_hull_2d

        q = p[[int(i) for i in convex_hull_2d([Vector(x) for x in p])]]
        e = np.roll(q, -1, 0) - q
        q, e = q[np.linalg.norm(e, axis=1) > 1e-9], e[np.linalg.norm(e, axis=1) > 1e-9]
        no = unit(np.stack([e[:, 1], -e[:, 0]], 1))
        k = (no * q).sum(1)
        no, k = no * np.sign(k)[:, None], np.abs(k)
        d = np.stack([np.cos(a), np.sin(a)], 1)
        with np.errstate(divide="ignore"):
            c = d @ no.T
            r = np.where(c > 1e-9, k / np.maximum(c, 1e-9), np.inf).min(1)
        p = d * r[:, None]
    p = doux(p, flou, ferme)
    return centre + p[:, :1] * u + p[:, 1:] * v


def reechantillonne(p, n, ferme=False):
    q = np.concatenate([p, p[:1]]) if ferme else p
    s = U.longueurs(q)
    t = np.linspace(0, s[-1], n, endpoint=not ferme)
    return np.stack([np.interp(t, s, q[:, c]) for c in range(3)], 1), s[-1]


def cadre_courbe(p, dehors, ferme):
    """Tangente, travers et dehors le long d'une courbe."""
    t = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)) if ferme else unit(np.gradient(p, axis=0))
    n = np.asarray(dehors, float)
    n = np.broadcast_to(n, p.shape) if n.ndim == 1 else n
    n = unit(n - t * (n * t).sum(1, keepdims=True))
    return t, np.cross(n, t), n


def nappe(nom, rangs, mat, ferme=False, taille=0.1, sens=1):
    """Surface par rangées de points (n, m, 3), UV en unités de matière."""
    rangs = np.asarray(rangs, float)
    n, m, _ = rangs.shape
    f, i, j = U.grille(n, m if ferme else m - 1, ferme)
    if sens < 0:
        f = f[:, ::-1]
    r = np.concatenate([rangs, rangs[:, :1]], 1) if ferme else rangs
    su = np.concatenate([np.zeros((n, 1)), np.cumsum(np.linalg.norm(np.diff(r, axis=1), axis=2), 1)], 1)
    sv = np.concatenate([np.zeros((1, r.shape[1])), np.cumsum(np.linalg.norm(np.diff(r, axis=0), axis=2), 0)], 0)
    c = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
    q = np.stack([np.stack([su[a, b], sv[a, b]], -1) / taille for a, b in (c[::-1] if sens < 0 else c)], 1)
    return U.maillage(nom, rangs.reshape(-1, 3), f, q, mat)


def bas_nappe(rangs, normales, ferme=False, bord=0.0):
    """La version légère d'une nappe : UV en mètres, à plat."""
    rangs, nor = np.asarray(rangs, float), np.asarray(normales, float)
    if ferme:
        rangs, nor = (np.concatenate([x, x[:, :1]], 1) for x in (rangs, nor))
    n, m, _ = rangs.shape
    su = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rangs, axis=1), axis=2).mean(0))])
    sv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rangs, axis=0), axis=2).mean(1))])
    uv = np.stack(np.meshgrid(su, sv), -1)
    f, _, _ = U.grille(n, m - 1, False)
    t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    p, q = rangs.reshape(-1, 3), nor.reshape(-1, 3)
    # Vers le dehors.
    a = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    if (a * q[t[:, 0]]).sum() < 0:
        t = t[:, ::-1]
    return U.piece(p, q, uv.reshape(-1, 2), t)


def section(l, e, arrondi=0.45, n=5):
    """Profil d'une bande de largeur l et d'épaisseur e, bords ronds : (travers, dehors), du bord gauche au bord droit."""
    r = e * arrondi
    a = np.linspace(0, math.pi / 2, n)
    g = np.stack([-l / 2 + r - r * np.cos(a), e - r + r * np.sin(a)], 1)
    d = np.stack([l / 2 - r + r * np.sin(a), e - r + r * np.cos(a)], 1)
    return np.concatenate([[[-l / 2, -0.002]], g, [[x, e] for x in np.linspace(-l / 2 + r, l / 2 - r, 7)[1:-1]], d, [[l / 2, -0.002]]])


def ruban(nom, p, dehors, l, e, mat, ferme=False, pas=0.004, bas=24, fil=None, bombe=0.0, marge=0.0035, largeur=None):
    """Bande cousue le long d'une courbe. `fil` : matière du fil de couture. Rend (objets, pièce légère)."""
    n = max(8, int(U.longueurs(np.concatenate([p, p[:1]]) if ferme else p)[-1] / pas))
    idx = np.linspace(0, len(p), n, endpoint=False) if ferme else np.linspace(0, len(p) - 1, n)
    prend = lambda a, ii: np.stack([np.interp(ii, np.arange(len(a) + (1 if ferme else 0)), np.append(a[:, c], a[0, c]) if ferme else a[:, c]) for c in range(3)], 1)
    D = np.broadcast_to(np.asarray(dehors, float), p.shape).copy()
    q = prend(p, idx)
    t, w, nn = cadre_courbe(q, unit(prend(D, idx)), ferme)
    s = section(l, e)
    k = 1.0 if largeur is None else np.array([largeur(i / n) for i in range(n)])[:, None, None]
    h = s[:, 1] + bombe * (1 - (2 * s[:, 0] / l) ** 2) * (s[:, 1] > 0)
    R = q[:, None] + w[:, None] * s[None, :, :1] * k + nn[:, None] * h[None, :, None]
    R = np.swapaxes(R, 0, 1)
    objs = [nappe(nom, R, mat, ferme, sens=-1)]
    if fil is not None:
        for c in (-1, 1):
            y = c * (l / 2 - marge)
            objs.append(points_de_couture(f"{nom}_fil", q + w * (y if largeur is None else y * k[:, 0]) + nn * (e + bombe * (1 - (2 * y / l) ** 2)), nn, fil, ferme=ferme))
    ib = np.linspace(0, len(p), bas, endpoint=False) if ferme else np.linspace(0, len(p) - 1, bas)
    qb = prend(p, ib)
    tb, wb, nb = cadre_courbe(qb, unit(prend(D, ib)), ferme)
    kb = 1.0 if largeur is None else np.array([largeur(i / bas) for i in range(bas)])[:, None]
    B = np.stack([qb - wb * l / 2 * kb - nb * 0.001, qb - wb * (l / 2 - e * 0.3) * kb + nb * (e + bombe * 0.4), qb + wb * (l / 2 - e * 0.3) * kb + nb * (e + bombe * 0.4), qb + wb * l / 2 * kb - nb * 0.001])
    N = np.stack([unit(nb - wb * 1.2), unit(nb * 1.5 - wb * 0.6), unit(nb * 1.5 + wb * 0.6), unit(nb + wb * 1.2)])
    b = bas_nappe(B, N, ferme)
    rang = np.repeat(np.arange(4), len(b["pos"]) // 4)
    b["milieu"] = np.flatnonzero(np.isin(rang[b["tri"]], (1, 2)).all(1))
    return objs, b


def points_de_couture(nom, p, n, mat, long=0.0042, vide=0.0018, r=0.00055, ferme=False):
    """Une ligne de fil : petits points couchés, à demi enfoncés."""
    q = np.concatenate([p, p[:1]]) if ferme else p
    nn = np.broadcast_to(np.asarray(n, float), p.shape)
    nn = np.concatenate([nn, nn[:1]]) if ferme else nn
    s = U.longueurs(q)
    k = max(1, int(s[-1] / (long + vide)))
    t = (np.arange(k) + 0.5) * s[-1] / k
    at = np.stack([np.interp(t, s, q[:, c]) for c in range(3)], 1)
    d = np.stack([np.interp(t + long / 2, s, q[:, c]) - np.interp(t - long / 2, s, q[:, c]) for c in range(3)], 1)
    up = np.stack([np.interp(t, s, nn[:, c]) for c in range(3)], 1)
    x = np.linspace(-1, 1, 7)
    c = np.stack([x * long / 2, 0 * x, r * 0.9 * (1 - x**4) - r * 0.35], 1)
    grain = U.tube(f"{nom}_point", c, lambda t: r * (0.55 + 0.45 * math.sin(math.pi * t) ** 0.5), 5, mat, 0.02)
    return U.disperse(nom, grain, [U.repere(a, b, u) for a, b, u in zip(at, d, up)], mat)


def pose_sur(surf, at, x, l, h, n=24, m=24, dehors=0.0, coin=0.0):
    """Un rectangle (l × h) posé sur la surface, centré en `at`, son axe x le long de `x` : grille (n+1, m+1), normales."""
    o, no = surf.pres(at)
    x = unit(np.asarray(x, float) - no * (np.asarray(x, float) @ no))
    y = np.cross(no, x)
    P, N = np.zeros((n + 1, m + 1, 3)), np.zeros((n + 1, m + 1, 3))
    for i in range(n + 1):
        for j in range(m + 1):
            q = o + x * (j / m - 0.5) * l + y * (i / n - 0.5) * h
            t = surf.rayon(q + no * 0.06, -no, 0.14)
            P[i, j], N[i, j] = t if t else surf.pres(q)
    for _ in range(3):
        N[1:-1, 1:-1] = unit(N[1:-1, 1:-1] + N[:-2, 1:-1] + N[2:, 1:-1] + N[1:-1, :-2] + N[1:-1, 2:])
    N = unit(N + no * 0.6)
    # Une pièce rapportée est tendue : elle passe au-dessus des petits plis au lieu de les suivre.
    Q = P.copy()
    for _ in range(12):
        Q[1:-1, 1:-1] = (Q[:-2, 1:-1] + Q[2:, 1:-1] + Q[1:-1, :-2] + Q[1:-1, 2:]) / 4
    creux = ((P - Q) * N).sum(-1)
    bosse = np.maximum(creux, 0)
    for _ in range(6):
        g = np.pad(bosse, 1, mode="edge")
        bosse = np.maximum(bosse, (g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:]) / 4)
    bord = np.clip(np.minimum.outer(np.minimum(np.arange(n + 1), n - np.arange(n + 1)), np.minimum(np.arange(m + 1), m - np.arange(m + 1))) / 4, 0, 1)
    return Q + N * (dehors + bosse + 0.0012 * bord)[..., None], N


def poche(nom, surf, at, x, l, h, mat, fil, e=0.0025, ventre=0.006, rabat=0.38):
    """Poche plaquée : le sac un peu gonflé, un rabat, deux rangs de points. Le détail seul : elle se cuit sur le vêtement."""
    P, N = pose_sur(surf, at, x, l, h, 36, 36, dehors=0.0018)
    u = np.linspace(-1, 1, 37)
    a, b = np.meshgrid(u, u)
    bord = np.clip((1 - np.maximum(np.abs(a), np.abs(b))) / 0.05, 0, 1) ** 0.5
    H = e * bord + ventre * np.clip(1 - a**2, 0, 1) * np.clip(1 - b**2, 0, 1) * np.clip(0.9 - b * 0.5, 0, 1)
    objs = [nappe(nom, P + N * H[..., None], mat, sens=1)]
    k = int(37 * (1 - rabat))
    R, M = P[k:], N[k:]
    u2 = np.linspace(-1, 1, 37)[None]
    v2 = np.linspace(0, 1, len(R))[:, None]
    be = np.clip(np.minimum(1 - np.abs(u2), v2 * 1.2) / 0.06, 0, 1) ** 0.5
    objs.append(nappe(f"{nom}_rabat", R + M * (H[k:] + 0.001 + 0.003 * be)[..., None], mat, sens=1))
    tour = lambda Q, i0, i1, j0, j1: np.concatenate([Q[i1, j0:j1 + 1][::-1], Q[i0:i1, j0][::-1], Q[i0, j0:j1 + 1], Q[i0:i1, j1]])
    S = P + N * (H + 0.0002)[..., None]
    objs.append(points_de_couture(f"{nom}_fil1", tour(S, 2, 34, 2, 34), tour(N, 2, 34, 2, 34), fil))
    S2 = R + M * (H[k:] + 0.0042)[..., None]
    objs.append(points_de_couture(f"{nom}_fil2", S2[2, 2:35], M[2, 2:35], fil))
    return objs


def boite(nom, m, l, p, h, mat, r=0.006, n=5):
    """Pavé aux arêtes rondes, dans le repère `m` : l en x, p en y, h en z."""
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = (v.co.x * l, v.co.y * p, v.co.z * h)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=n, affect="EDGES", profile=0.5)
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    v = np.array([x.co[:] for x in me.vertices])
    f = [list(q.vertices) for q in me.polygons]
    bpy.data.meshes.remove(me)
    m = np.asarray(m, float)
    pos = v @ m[:3, :3].T + m[:3, 3]
    uv = [c for q in f for c in v[q][:, [0, 2]] / 0.1]
    return U.maillage(nom, pos, f, np.array(uv), mat)


FACES = lambda l, p, h: (("a", (0, 1, 0), (-1, 0, 0), (0, 0, 1), l, h, p), ("b", (1, 0, 0), (0, 1, 0), (0, 0, 1), p, h, l), ("c", (-1, 0, 0), (0, -1, 0), (0, 0, 1), p, h, l), ("d", (0, 0, 1), (1, 0, 0), (0, 1, 0), l, p, h), ("e", (0, 0, -1), (-1, 0, 0), (0, 1, 0), l, p, h), ("f", (0, -1, 0), (1, 0, 0), (0, 0, 1), l, h, p))


def boite_bas(m, l, p, h, k=0.86, faces="abcdef"):
    """Pavé léger (arêtes adoucies par les normales), développé en croix. `faces` : lesquelles garder (avant y+, haut z+…)."""
    m = np.asarray(m, float)
    out, x0 = [], 0.0
    for nom, n, a, b, da, db, dn in FACES(l, p, h):
        if nom not in faces:
            continue
        n, a, b = map(np.array, (n, a, b))
        s = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)], float)
        pos = n * dn / 2 + s[:, :1] * a * da / 2 + s[:, 1:] * b * db / 2
        nor = unit(n + 0.42 * (s[:, :1] * a + s[:, 1:] * b))
        uv = (s + 1) / 2 * (da, db) + (x0, 0)
        x0 += da + 0.004
        out.append(U.piece(pos @ m[:3, :3].T + m[:3, 3], nor @ m[:3, :3].T, uv, [[0, 1, 2], [0, 2, 3]]))
    return U.reunit(*out)


def boite_ronde(m, l, p, h, r, faces="abcdef"):
    """Le même pavé, arêtes vraiment rondes, développé pareil : de près et par les yeux, un angle vif se voit."""
    m = np.asarray(m, float)
    out, x0 = [], 0.0
    r = min(r, 0.45 * min(l, p, h))
    for nom, n, a, b, da, db, dn in FACES(l, p, h):
        if nom not in faces:
            continue
        n, a, b = (np.array(q, float) for q in (n, a, b))
        g = np.array([-1.0, -1.0, 1.0, 1.0])
        bord = np.array([1.0, 0.0, 0.0, 1.0])
        s, t = (q.ravel()[:, None] for q in np.meshgrid(g, g))
        es, et = (q.ravel()[:, None] for q in np.meshgrid(bord, bord))
        nor = unit(n + es * s * a + et * t * b)
        pos = n * (dn / 2 - r) + s * a * (da / 2 - r) + t * b * (db / 2 - r) + nor * r
        us, ut = s * (da / 2 - r * (1 - es)), t * (db / 2 - r * (1 - et))
        q = (np.arange(3)[:, None] * 4 + np.arange(3)[None]).ravel()
        out.append(U.piece(pos @ m[:3, :3].T + m[:3, 3], nor @ m[:3, :3].T, np.concatenate([us + da / 2 + x0, ut + db / 2], 1), np.concatenate([np.stack([q, q + 1, q + 5], 1), np.stack([q, q + 5, q + 4], 1)])))
        x0 += da + 0.004
    return U.reunit(*out)


def contour(v, f, g):
    """Lignes où la valeur `g` (par point) change de signe : liste de courbes (n, 3)."""
    v, g = np.asarray(v, float), np.asarray(g, float)
    seg, pt = [], {}

    def coupe(a, b):
        k = (min(a, b), max(a, b))
        if k not in pt:
            t = g[k[0]] / (g[k[0]] - g[k[1]])
            pt[k] = v[k[0]] + (v[k[1]] - v[k[0]]) * t
        return k

    for x in f:
        c = [coupe(a, b) for a, b in zip(x, np.roll(x, -1)) if (g[a] < 0) != (g[b] < 0)]
        for i in range(0, len(c) - 1, 2):
            seg.append((c[i], c[i + 1]))
    lien = {}
    for a, b in seg:
        lien.setdefault(a, []).append(b)
        lien.setdefault(b, []).append(a)
    out, vus = [], set()
    for debut in sorted(lien, key=lambda k: len(lien[k])):
        if debut in vus:
            continue
        ligne, x = [debut], debut
        vus.add(debut)
        while True:
            s = [y for y in lien[x] if y not in vus]
            if not s:
                break
            x = s[0]
            vus.add(x)
            ligne.append(x)
        if len(ligne) > 5:
            out.append(np.array([pt[k] for k in ligne]))
    return out


def borne(lignes, garde):
    """Ne garde des courbes que les bouts où `garde(points)` est vrai."""
    out = []
    for l in lignes:
        k = np.flatnonzero(np.diff(np.concatenate([[0], garde(l).astype(int), [0]])))
        out += [l[a:b] for a, b in zip(k[::2], k[1::2]) if b - a > 3]
    return out


def developpe(v, tri, zones, nor):
    """Met à plat chaque zone de triangles (un disque de tissu), en mètres. Rend une pièce légère, et le point d'origine de chaque sommet."""
    out, src = [], []
    for z in np.unique(zones):
        t = tri[zones == z]
        for t in ilots(t):
            n, t2 = np.unique(t, return_inverse=True)
            t2 = t2.reshape(-1, 3)
            o = U.maillage("plat", v[n], t2)
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            o.data.uv_layers.new(name="uv")
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0)
            bpy.ops.object.mode_set(mode="OBJECT")
            q = np.empty(len(o.data.loops) * 2, np.float32)
            o.data.uv_layers["uv"].data.foreach_get("uv", q)
            li = np.empty(len(o.data.loops), np.int32)
            o.data.loops.foreach_get("vertex_index", li)
            uv = np.zeros((len(n), 2))
            uv[li] = q.reshape(-1, 2)
            bpy.data.objects.remove(o)
            out.append(a_l_echelle(U.piece(v[n], nor[n], uv, t2)))
            src.append(n)
    return out, src


def a_l_echelle(p):
    """UV ramenées en mètres, droites : la plus petite boîte."""
    a, b, c = (p["pos"][p["tri"][:, k]] for k in range(3))
    d, e, f = (p["uv"][p["tri"][:, k]] for k in range(3))
    s = np.linalg.norm(np.cross(b - a, c - a), axis=1).sum()
    u = np.abs(np.cross(e - d, f - d)).sum()
    uv = p["uv"] * math.sqrt(s / max(u, 1e-12))
    best = None
    for k in np.linspace(0, math.pi / 2, 31):
        r = uv @ np.array([[math.cos(k), -math.sin(k)], [math.sin(k), math.cos(k)]]).T
        t = np.ptp(r, axis=0).prod()
        if best is None or t < best[0] - 1e-9:
            best = (t, r)
    return p | {"uv": best[1] - best[1].min(0)}


def ilots(tri):
    """Groupes de triangles qui se touchent par un sommet."""
    n = tri.max() + 1
    r = np.arange(n)
    while True:
        m = r[tri].min(1)
        q = r.copy()
        for c in range(3):
            np.minimum.at(q, tri[:, c], m)
        q = q[q]
        if (q == r).all():
            break
        r = q
    k = r[tri[:, 0]]
    return [tri[k == x] for x in np.unique(k)]


def range_ilots(pieces, marge, cote=1024):
    """Place les îlots (UV en mètres × densité) dans un carré : étagères, à la plus grande échelle qui tienne."""
    L = []
    for p in pieces:
        for t in ilots(p["tri"]):
            n = np.unique(t)
            q = p["uv"][n] * p.get("densite", 1.0)
            L.append([p, n, q - q.min(0), np.ptp(q, axis=0)])
    for x in L:
        # Couchés : la hauteur est le petit côté.
        if x[3][1] > x[3][0]:
            x[2] = np.stack([x[2][:, 1], x[3][0] - x[2][:, 0]], 1)
            x[3] = x[3][::-1].copy()
    L.sort(key=lambda x: -x[3][1])
    m = marge / cote

    def essai(k):
        libres, haut, out = [], 0.0, []
        for x in L:
            l, h = x[3] * k + 2 * m
            if l > 1 or h > 1:
                return None
            for r in sorted(libres, key=lambda r: r[3]):
                if r[2] >= l and r[3] >= h:
                    out.append((r[0], r[1]))
                    libres.remove(r)
                    libres += [[r[0] + l, r[1], r[2] - l, h], [r[0], r[1] + h, r[2], r[3] - h]]
                    break
            else:
                if haut + h > 1:
                    return None
                out.append((0.0, haut))
                libres.append([l, haut, 1 - l, h])
                haut += h
        return out

    a, b = 0.0, 50.0
    for _ in range(40):
        c = (a + b) / 2
        a, b = (c, b) if essai(c) else (a, c)
    for x, (u, v) in zip(L, essai(a)):
        x[0].setdefault("place", np.zeros_like(x[0]["uv"]))[x[1]] = x[2] * a + (u + m, v + m)
    for p in pieces:
        p["uv"] = p.pop("place")
    return a * cote


def imbrique(pieces, marge, cote=1024, grille=256):
    """Range les îlots par leur vraie forme, pas par leur boîte : les creux des uns logent les autres. Dessinés sur une grille
    grossière, posés du plus grand au plus petit, chacun au premier endroit libre en partant du bas, dans quatre sens."""
    L = []
    for p in pieces:
        for t in ilots(p["tri"]):
            n = np.unique(t)
            q = p["uv"][n] * p.get("densite", 1.0)
            x = p["uv"][t]
            if ((x[:, 1, 0] - x[:, 0, 0]) * (x[:, 2, 1] - x[:, 0, 1]) - (x[:, 1, 1] - x[:, 0, 1]) * (x[:, 2, 0] - x[:, 0, 0])).sum() < 0:
                # Jamais en miroir : le jeu calcule le relief d'après les UV et l'inverserait.
                q = q * (-1, 1)
            r = np.full(len(p["uv"]), -1)
            r[n] = np.arange(len(n))
            L.append([p, n, q - q.min(0), r[t]])

    def dessin(q, t, k):
        """Cases touchées par l'îlot à l'échelle k, marge comprise."""
        m = marge / cote * grille
        a = q * k * grille + m + 0.5
        h, l = int(a[:, 1].max() + m + 1.5), int(a[:, 0].max() + m + 1.5)
        im = np.zeros((h, l), bool)
        x = a[t]
        c = np.linalg.norm(np.roll(x, -1, 1) - x, axis=2).max(1)
        for e in (3, 6, 12, 24, 48, 96, 192, 384):
            g = (c * 1.5 + 1 <= e) & (c * 1.5 + 1 > (0 if e == 3 else e / 2))
            if not g.any():
                continue
            u, v = np.meshgrid(np.linspace(0, 1, e), np.linspace(0, 1, e))
            w = u + v <= 1 + 1e-6
            z = x[g][:, :1] + u[w][None, :, None] * (x[g][:, 1:2] - x[g][:, :1]) + v[w][None, :, None] * (x[g][:, 2:] - x[g][:, :1])
            im[z[..., 1].astype(int).ravel(), z[..., 0].astype(int).ravel()] = True
        b = int(math.ceil(m))
        out = im.copy()
        for dy in range(-b, b + 1):
            for dx in range(-b, b + 1):
                if dx * dx + dy * dy <= (b + 0.3) ** 2:
                    out[max(0, dy) : h + min(0, dy), max(0, dx) : l + min(0, dx)] |= im[max(0, -dy) : h + min(0, -dy), max(0, -dx) : l + min(0, -dx)]
        return out

    tourne = lambda q, r: [q, np.stack([q[:, 1], np.ptp(q[:, 0]) - q[:, 0]], 1), np.ptp(q, 0) - q, np.stack([np.ptp(q[:, 1]) - q[:, 1], q[:, 0]], 1)][r]
    aire = lambda x: (lambda a, b, c: np.abs(np.cross(np.c_[b - a, 0 * a[:, 0]], np.c_[c - a, 0 * a[:, 0]])[:, 2]).sum())(*(x[2][x[3][:, i]] for i in range(3)))
    L.sort(key=lambda x: -np.ptp(x[2], 0).max() * 0.5 - aire(x) ** 0.5)
    T = 2 * grille

    def essai(k):
        plein = np.zeros((T, T), np.float32)
        plein[grille:, :] = plein[:, grille:] = 1
        F = np.fft.rfft2(plein)
        out = []
        for x in L:
            best = None
            d0 = dessin(x[2], x[3], k)
            for r in range(4):
                # Même quart de tour que `tourne`, lignes vers le haut.
                d = np.rot90(d0, r)
                h, l = d.shape
                if h > grille or l > grille:
                    continue
                m = np.zeros((T, T), np.float32)
                m[:h, :l] = d
                c = np.fft.irfft2(F * np.conj(np.fft.rfft2(m)), (T, T))[: grille - h + 1, : grille - l + 1]
                y, z = np.nonzero(c < 0.5)
                if not len(y):
                    continue
                i = np.argmin((y + h) * 1000 + z + l)
                if best is None or (y[i] + h) * 1000 + z[i] + l < best[0]:
                    best = ((y[i] + h) * 1000 + z[i] + l, r, y[i], z[i], d)
            if best is None:
                return None
            _, r, y, z, d = best
            plein[y : y + d.shape[0], z : z + d.shape[1]] += d
            F = np.fft.rfft2(plein)
            out.append((r, y, z))
        return out

    total = sum(aire(x) for x in L) / 2
    b, a, bon = math.sqrt(0.92 / total), 0.0, None
    c = math.sqrt(0.55 / total)
    for _ in range(9):
        e = essai(c)
        if e:
            a, bon = c, e
        else:
            b = c
        c = (a + b) / 2 if a else c * 0.88
    k = a
    m = marge / cote
    for x, (r, y, z) in zip(L, bon):
        q = tourne(x[2], r) * k + m + 0.5 / grille
        x[0].setdefault("place", np.zeros_like(x[0]["uv"]))[x[1]] = q + (z / grille, y / grille)
    for p in pieces:
        p["uv"] = p.pop("place")
    return k * cote


def couvre(uv, tri, cote, bord=0):
    """Les points d'une image que touchent ces triangles, élargis de `bord`."""
    m = np.zeros((cote, cote), bool)
    for x in uv[tri] * cote:
        e = int(np.linalg.norm(np.roll(x, -1, 0) - x, axis=1).max() * 1.5) + 2
        u, v = np.meshgrid(np.linspace(0, 1, e), np.linspace(0, 1, e))
        k = u + v <= 1 + 1e-6
        z = x[0] + u[k][:, None] * (x[1] - x[0]) + v[k][:, None] * (x[2] - x[0])
        i = np.clip(z.astype(int), 0, cote - 1)
        m[i[:, 1], i[:, 0]] = True
    for _ in range(bord):
        m = m | np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)
    return m


def attribut(o, nom, val):
    a = o.data.attributes.new(nom, "FLOAT", "POINT")
    a.data.foreach_set("value", np.asarray(val, np.float32))


def anneau(nom, at, axe, R, r, mat, seg=28, rond=10, bas=None):
    """Tore ; avec `bas=(seg, rond)`, rend aussi la version légère."""
    axe = unit(axe)
    u = unit(np.cross(axe, (0.0, 0.0, 1.0) if abs(axe[2]) < 0.9 else (1.0, 0, 0)))
    w = np.cross(axe, u)
    t = np.linspace(0, TAU, seg, endpoint=False)
    c = np.asarray(at) + R * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * w)
    o = U.tube(nom, c, r, rond, mat, 0.05, ferme=True)
    if not bas:
        return o
    t, q = np.linspace(0, TAU, bas[0] + 1), np.linspace(0, TAU, bas[1] + 1)
    d = np.cos(t)[:, None] * u + np.sin(t)[:, None] * w
    N = np.cos(q)[:, None, None] * d[None] + np.sin(q)[:, None, None] * axe
    return o, bas_nappe(np.asarray(at) + R * d[None] + r * N, N)


def manchon(nom, surfaces, at, axe, x, y, bas_, haut_, e, mat, fil=None, jeu=0.003, loin=0.10, n=160, rangs=22, seg=12, marge=0.004):
    """Un manchon qui enveloppe un membre de `bas_` à `haut_` (m le long de `axe`) et suit ce qu'il recouvre. Rend (objets, pièce légère)."""
    at, axe = np.asarray(at, float), np.asarray(axe, float)
    H = np.linspace(bas_, haut_, rangs)
    C = [at + axe * h for h in H]
    P = np.array([tour_de(surfaces, c, x, y, n, flou=5, loin=loin) for c in C])
    r = np.linalg.norm(P - np.array(C)[:, None], axis=2)
    # Là où il dépasse ce qu'il recouvre, il en prolonge le bout.
    bon = np.flatnonzero(r.min(1) > 0.012)
    for i in range(rangs):
        if i not in bon:
            j = bon[np.argmin(np.abs(bon - i))]
            P[i], r[i] = P[j] + C[i] - C[j], r[j]
    D = (P - np.array(C)[:, None]) / r[..., None]
    # Raide : il passe au-dessus du plus gros pli voisin, puis se lisse dans sa longueur.
    g = np.pad(r, ((2, 2), (0, 0)), mode="edge")
    r = np.max([g[k : k + rangs] for k in range(5)], 0)
    for _ in range(6):
        g = np.pad(r, ((1, 1), (0, 0)), mode="edge")
        r = np.maximum(r, (g[:-2] + 2 * r + g[2:]) / 4)
    r = r + jeu
    S = np.array(C)[:, None] + D * r[..., None]
    k = np.clip(np.minimum(H - bas_, haut_ - H) / (e * 0.9), 0, 1) ** 0.5
    ext = S + D * (e * (0.35 + 0.65 * k))[:, None, None]
    R = np.concatenate([[S[0] - D[0] * 0.002 + axe * 0.001], ext, [S[-1] - D[-1] * 0.002 - axe * 0.001]])
    objs = [nappe(nom, R, mat, ferme=True)]
    if fil is not None:
        for h in (bas_ + marge, haut_ - marge):
            i = np.interp(h, H, np.arange(rangs))
            a, b, t = int(i), min(rangs - 1, int(i) + 1), i - int(i)
            objs.append(points_de_couture(f"{nom}_fil", ext[a] * (1 - t) + ext[b] * t + D[a] * 0.0002, D[a], fil, ferme=True))
    kj = np.linspace(0, n, seg + 1).astype(int)[:-1]
    # Aux deux bouts, un rebord qui rentre : on ne voit pas au travers.
    ii = [0, 0, rangs // 2, rangs - 1, rangs - 1]
    N = [unit(-axe * 1.0 + D[0] * 0.2), unit(D[0] - axe * 0.35), D[rangs // 2], unit(D[-1] + axe * 0.35), unit(axe * 1.0 + D[-1] * 0.2)]
    B = np.array([S[i][kj] + D[i][kj] * (-0.014 if k in (0, 4) else e * (0.85 if i in (0, rangs - 1) else 1)) for k, i in enumerate(ii)])
    return objs, bas_nappe(B, np.array([q[kj] for q in N]), ferme=True), lambda h: S[int(round(np.interp(h, H, np.arange(rangs))))] + D[0] * e
