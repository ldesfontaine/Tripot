"""
Étude 3D : fabrique les feuilles de matières. Une couche = une matière qui se répète, rangée en quatre tuiles grises :
    relief x | relief y
    rugosité | mélange (0 : teinte basse, 1 : teinte haute)
La couleur reste dans les sommets : la feuille ne porte que ce qui varie autour d'elle. Gris pur, donc un WebP sans mélange entre canaux.

    blender --background --python feuilles.py -- <dossier de sortie> [couche…]
Sources : /tel/<id>/*.jpg, photos CC0 de Poly Haven. Le lambris est modelé et cuit ici.
"""
import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
SORTIE = Path(args[0])
VOULU = args[1:]
N = 1024
rng = np.random.default_rng(7)
V, U = np.meshgrid((np.arange(N) + 0.5) / N, (np.arange(N) + 0.5) / N, indexing="ij")  # rang croissant = vers le haut
TAU = math.tau


# --- Outils -------------------------------------------------------------------------------------------------

def image(chemin):
    i = bpy.data.images.load(str(chemin))
    i.colorspace_settings.name = "Non-Color"
    w, h = i.size
    b = np.empty(w * h * 4, np.float32)
    i.pixels.foreach_get(b)
    bpy.data.images.remove(i)
    return b.reshape(h, w, 4)[..., :3]


def photo(nom, carte):
    return image(f"/tel/{nom}/{carte}.jpg")


def redim(a, n):
    """Réduction par moyenne, taille divisible."""
    k = a.shape[0] // n
    return a[: n * k, : n * k].reshape(n, k, n, k, *a.shape[2:]).mean((1, 3))


def tuile(a, fois):
    """La même image, `fois` fois dans la tuile."""
    b = redim(a, N // fois)
    return np.tile(b, (fois, fois) + (1,) * (a.ndim - 2))


def flou(a, s):
    """Flou gaussien qui boucle, par Fourier."""
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * (math.pi * s) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.fft.ifft2(np.fft.fft2(a) * g).real


def bruit(k, octaves=4, graine=0, etire=(1, 1)):
    """Bruit qui boucle, centré, d'écart-type 1. `k` : motifs par tuile ; `etire` : (u, v)."""
    r = np.random.default_rng(1000 + graine)
    f = np.fft.fftfreq(N) * N
    fu, fv = np.meshgrid(f / etire[0], f / etire[1])
    d = np.hypot(fu, fv)
    p = np.zeros((N, N))
    for o in range(octaves):
        p += 0.55 ** o * np.exp(-((np.log2(np.maximum(d, 1e-3) / (k * 2 ** o))) ** 2) * 2.0) / (k * 2 ** o)
    a = np.fft.ifft2(np.fft.fft2(r.standard_normal((N, N))) * p).real
    return (a - a.mean()) / a.std()


def relief(h, metres):
    """Hauteur (m) vers relief x, y. `metres` : côté de la tuile, ou (largeur, hauteur)."""
    mu, mv = metres if isinstance(metres, tuple) else (metres, metres)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * N / (2 * mu)
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * N / (2 * mv)
    return normale(-dx, -dy)


def normale(x, y):
    l = np.sqrt(x * x + y * y + 1)
    return np.stack([x / l, y / l], -1)


def pentes(n):
    z = np.sqrt(np.maximum(0.02, 1 - n[..., 0] ** 2 - n[..., 1] ** 2))
    return n[..., 0] / z, n[..., 1] / z


def plus(*ns):
    """Additionne des reliefs."""
    x = sum(pentes(n)[0] for n in ns)
    y = sum(pentes(n)[1] for n in ns)
    return normale(x, y)


def force(n, k):
    x, y = pentes(n)
    return normale(x * k, y * k)


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rampe(rgb):
    """Une photo en couleur vers une seule valeur, et ses deux teintes : l'axe principal de ses couleurs."""
    p = rgb.reshape(-1, 3)
    m = p.mean(0)
    _, _, vt = np.linalg.svd((p - m)[:: 37], full_matrices=False)
    axe = vt[0] * np.sign(vt[0].sum())
    t = (p - m) @ axe
    lo, hi = np.percentile(t, 0.7), np.percentile(t, 99.3)
    reste = np.abs((p - m) - t[:, None] * axe).mean() * 255
    a = np.clip((t - lo) / (hi - lo), 0, 1).reshape(rgb.shape[:2])
    la, lb = lin(np.clip(m + axe * lo, 0, 1)), lin(np.clip(m + axe * hi, 0, 1))
    # La nuance de la photo compte pour un tiers : la teinte vient des sommets, la photo donne surtout le clair et le sombre.
    gris = lambda c: np.full(3, c @ (0.3, 0.55, 0.15)) / (lin(m) @ (0.3, 0.55, 0.15)) * lin(m)
    la, lb = la * 0.35 + gris(la) * 0.65, lb * 0.35 + gris(lb) * 0.65
    moyen = (la[None] + (lb - la)[None] * a.reshape(-1, 1)).mean(0)
    return a, (la / moyen).round(4).tolist(), (lb / moyen).round(4).tolist(), float(reste)


def normalise(a, moyenne=0.5, ecart=0.16):
    return np.clip(moyenne + (a - a.mean()) / a.std() * ecart, 0, 1)


def marche(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def nph(nom):
    n = photo(nom, "relief") * 2 - 1
    return n[..., :2]


# --- Lambris, modelé puis cuit dans Blender -----------------------------------------------------------------
LAMBRIS = (1.0, 0.9)
OUVRE = (0.095, 0.905, 0.10, 0.80)  # u0, u1, v0, v1 en mètres


def profil(d):
    """Hauteur de la moulure à `d` mètres du bord du cadre."""
    q = [(0, 0), (0.004, 0.0035), (0.009, 0.0045), (0.014, 0.002), (0.020, -0.006), (0.027, -0.011), (0.034, -0.0125), (0.052, -0.0125), (0.055, -0.0115), (0.100, -0.0005), (0.104, 0.0035), (0.108, 0.0040), (0.116, 0.0040)]
    return np.interp(d, *zip(*q))


def lambris_cuit():
    """Modelage haute définition, puis relief et creux cuits par Cycles sur une plaque."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 24
    lw, lh = LAMBRIS
    u0, u1, v0, v1 = OUVRE
    ds = np.unique(np.concatenate([np.linspace(0, 0.036, 28), np.linspace(0.05, 0.057, 6), np.linspace(0.098, 0.116, 16)]))
    pts, faces = [], []

    def rect(d, z):
        i = len(pts)
        pts.extend([(u0 + d, v0 + d, z), (u1 - d, v0 + d, z), (u1 - d, v1 - d, z), (u0 + d, v1 - d, z)])
        return i

    # Le cadre dépasse la tuile : les voisins font leur ombre.
    a = len(pts)
    pts.extend([(-0.1, -0.1, 0), (lw + 0.1, -0.1, 0), (lw + 0.1, lh + 0.1, 0), (-0.1, lh + 0.1, 0)])
    rangs = [a] + [rect(d, float(profil(d))) for d in ds]
    for p, q in zip(rangs, rangs[1:]):
        for k in range(4):
            faces.append((p + k, p + (k + 1) % 4, q + (k + 1) % 4, q + k))
    faces.append(tuple(rangs[-1] + k for k in range(4)))
    me = bpy.data.meshes.new("haut")
    me.from_pydata(pts, [], faces)
    haut = bpy.data.objects.new("haut", me)
    s.collection.objects.link(haut)
    bas_me = bpy.data.meshes.new("bas")
    bas_me.from_pydata([(0, 0, 0), (lw, 0, 0), (lw, lh, 0), (0, lh, 0)], [], [(0, 1, 2, 3)])
    uv = bas_me.uv_layers.new(name="uv")
    for l, c in zip(uv.data, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        l.uv = c
    bas = bpy.data.objects.new("bas", bas_me)
    s.collection.objects.link(bas)
    mat = bpy.data.materials.new("m")
    mat.use_nodes = True
    bas_me.materials.append(mat)
    me.materials.append(bpy.data.materials.new("h"))
    out = {}
    s.world = s.world or bpy.data.worlds.new("w")
    s.world.light_settings.distance = 0.06
    for genre in ("NORMAL", "AO"):
        im = bpy.data.images.new(genre, N, N, float_buffer=True)
        im.colorspace_settings.name = "Non-Color"
        n = mat.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = im
        mat.node_tree.nodes.active = n
        for o in s.objects:
            o.select_set(True)
        bpy.context.view_layer.objects.active = bas
        bpy.ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=0.03, max_ray_distance=0.08, margin=0)
        b = np.empty(N * N * 4, np.float32)
        im.pixels.foreach_get(b)
        out[genre] = b.reshape(N, N, 4)[..., :3].astype(float)
    return out["NORMAL"][..., :2] * 2 - 1, np.clip(out["AO"][..., 0], 0, 1)


def bois(nom="black_walnut_veneer_01"):
    a, lo, hi, reste = rampe(photo(nom, "couleur"))
    return a, lo, hi, reste, nph(nom), photo(nom, "rugosite")[..., 0]


def tourne(a, k, du=0, dv=0):
    return np.roll(np.rot90(a, k), (int(dv * N), int(du * N)), (0, 1))


def tourne_n(n, k, du=0, dv=0):
    m = tourne(n, k, du, dv)
    for _ in range(k % 4):
        m = np.stack([-m[..., 1], m[..., 0]], -1)
    return m


# --- Les couches --------------------------------------------------------------------------------------------
# Chaque fonction rend relief, rugosité, mélange, et ce que le jeu doit savoir : côté (m), teintes basse et haute.

def noyer():
    a, lo, hi, reste, n, r = bois()
    # Verni satiné, frotté par endroits.
    rug = 0.36 + 0.10 * (r - r.mean()) / r.std() * 0.5 + 0.05 * bruit(3, 3, 1)
    fil = relief(0.00009 * normalise(a, 0, 1), 1.0)
    return plus(force(n, 1.2), fil), rug, a, dict(cote=[1, 1], bas=lo, haut=hi, reste=reste)


def lambris():
    nb, ao = lambris_cuit()
    a, lo, hi, reste, n, r = bois()
    # Le second placage a des veines très dessinées : fondu au premier, il garde la variété sans faire motif.
    a2, _, _, _, n2, _ = bois("black_walnut_veneer_02")
    a2 = np.clip(0.42 * a2 + 0.58 * np.roll(a, 311, 0), 0, 1)
    lw, lh = LAMBRIS
    x, y = U * lw, V * lh
    u0, u1, v0, v1 = OUVRE
    dedans = np.minimum(np.minimum(x - u0, u1 - x), np.minimum(y - v0, v1 - y))
    montant = (dedans < 0) & ((x < u0) | (x > u1))
    traverse = (dedans < 0) & ~montant
    haut_bas = (np.minimum(y - v0, v1 - y) < np.minimum(x - u0, u1 - x)) & (dedans >= 0) & (dedans < 0.05)
    panneau = (dedans >= 0) & ~haut_bas
    m, f = np.zeros((N, N)), np.zeros((N, N, 2))
    sens = FIL
    for ou, src, sn, k, du, dv in ((montant, a, n, sens, 0.13, 0.4), (traverse, a, n, sens + 1, 0.2, 0.31), (panneau, a2, n2, sens, 0.0, 0.0), (haut_bas, a, n, sens + 1, 0.6, 0.7)):
        m[ou], f[ou] = tourne(src, k, du, dv)[ou], tourne_n(sn, k, du, dv)[ou]
    # Joints d'assemblage entre montants et traverses.
    joint = np.exp(-((np.minimum(np.abs(x - u0), np.abs(x - u1)) / 0.0012) ** 2)) * (dedans < 0)
    creux = marche(0.35, 1.0, ao)
    crasse = np.clip(1 - ao, 0, 1) ** 0.8
    m = np.clip(m * (0.35 + 0.65 * creux) - 0.35 * joint - 0.16 * crasse * (0.7 + 0.3 * bruit(9, 3, 4)), 0, 1)
    rug = 0.34 + 0.30 * crasse + 0.05 * bruit(4, 3, 2) + 0.03 * bruit(40, 2, 3)
    return plus(nb, force(f, 0.9), relief(-0.0006 * joint, LAMBRIS)), rug, m, dict(cote=[lw, lh], bas=[round(v * 0.55, 4) for v in lo], haut=hi, reste=reste)


def moquette():
    cote = 1.6
    n = nph("dirty_carpet")
    h = photo("dirty_carpet", "hauteur")[..., 0]
    poil = tuile(h, 4)
    np4 = tuile(n, 4)
    # Treillis en losange, médaillon au centre, semis de points : deux motifs par tuile, décalés.
    j1, j2 = 0.0016 * bruit(170, 1, 11), 0.0016 * bruit(170, 1, 12)
    p, q = (U + j1) * 2, (V + j2) * 2
    c = np.abs((p % 1) - 0.5), np.abs((q % 1) - 0.5)
    d = c[0] + c[1]
    trait = lambda d, at, w: 1 - marche(w, w + 0.012, np.abs(d - at))
    motif = np.maximum(trait(d, 0.5, 0.012), trait(d, 0.455, 0.004))
    for cx, cy in ((0.5, 0.5), (0.0, 0.0)):
        x, y = (p - cx + 0.5) % 1 - 0.5, (q - cy + 0.5) % 1 - 0.5
        r, t = np.hypot(x, y), np.arctan2(y, x)
        petale = r - (0.150 + 0.045 * np.cos(4 * t) + 0.018 * np.cos(8 * t))
        motif = np.maximum(motif, 1 - marche(0.004, 0.016, np.abs(petale)))
        motif = np.maximum(motif, 1 - marche(0, 0.012, r - (0.062 + 0.024 * np.cos(4 * t + math.pi))))
        motif = np.maximum(motif, 1 - marche(0, 0.010, np.abs(np.abs(x) - 0.27) + np.abs(np.abs(y) - 0.0) - 0.022))
        motif = np.maximum(motif, 1 - marche(0, 0.010, np.abs(np.abs(y) - 0.27) + np.abs(np.abs(x) - 0.0) - 0.022))
    grain = normalise(poil, 0, 1)
    m = np.clip(0.10 + 0.55 * motif + grain * (0.055 + 0.05 * motif) + 0.03 * bruit(5, 3, 13), 0, 1)
    rel = plus(force(np4, 0.9), relief(0.0007 * flou(motif, 2.5), cote))
    return rel, 0.93 + 0.03 * grain, m, dict(cote=[cote, cote], bas=[0.72, 0.70, 0.70], haut=[2.9, 5.2, 2.9])


def marbre():
    # Une photo CC0 de marbre blanc veiné manque chez Poly Haven : veines calculées, bruit replié sur lui-même.
    du, dv = 0.05 * bruit(2, 4, 22), 0.05 * bruit(2, 4, 23)
    x, y = ((U + du) * N - 0.5) % N, ((V + dv) * N - 0.5) % N
    i, j = x.astype(int), y.astype(int)
    fx, fy = x - i, y - j

    def lit(a):
        c = lambda q, r: a[(j + r) % N, (i + q) % N]
        return (c(0, 0) * (1 - fx) + c(1, 0) * fx) * (1 - fy) + (c(0, 1) * (1 - fx) + c(1, 1) * fx) * fy

    veine = lambda k, g, w: np.exp(-np.abs(lit(bruit(k, 2, g, (1.0, 0.55)))) / w)
    fine = veine(3, 25, 0.018) * marche(-0.6, 0.9, bruit(3, 2, 30))
    large = veine(2, 26, 0.10) * marche(-0.2, 1.3, bruit(2, 2, 27))
    m = 0.86 + 0.030 * bruit(3, 4, 24) - 0.52 * flou(fine, 0.7) - 0.17 * flou(large, 3) - 0.20 * flou(veine(7, 31, 0.016), 0.6) * marche(0.2, 1.4, bruit(3, 2, 32))
    # Dalles de 80 cm, chacune un peu plus claire ou plus sombre ; joint fin, un rien enfoncé.
    p, q = (U * 2) % 1, (V * 2) % 1
    joint = np.exp(-((np.minimum(np.minimum(p, 1 - p), np.minimum(q, 1 - q)) * 0.8 / 0.0016) ** 2))
    dalle = np.array([[0.02, -0.035], [-0.02, 0.03]])[(V * 2).astype(int) % 2, (U * 2).astype(int) % 2]
    m = m + dalle - 0.5 * joint
    rug = 0.15 + 0.03 * np.abs(bruit(5, 4, 21)) + 0.05 * (1 - m) + 0.05 * marche(0.8, 2.4, bruit(6, 4, 28)) + 0.35 * joint
    return relief(0.000012 * bruit(60, 2, 29) - 0.0005 * joint, 1.6), rug, np.clip(m, 0, 1), dict(cote=[1.6, 1.6], bas=[0.36, 0.35, 0.36], haut=[1.12, 1.12, 1.11])


def papier():
    cote = 0.6
    # Damas : réseau d'ogives, palmette dans chaque maille ; un motif satiné sur fond mat.
    m = np.zeros((N, N))
    trace = lambda d, w=0.0: 1 - marche(w, w + 0.007, d)
    for cx, cy in ((0.5, 0.5), (0.0, 0.0)):
        x, y = (U - cx + 0.5) % 1 - 0.5, (V - cy + 0.5) % 1 - 0.5
        x = np.abs(x)
        f = np.zeros((N, N))
        # Une fleur de pavot vue de face, trois étages de pétales, puis des feuilles d'acanthe qui l'enserrent.
        for h, r, n0, k in ((0.10, 0.115, 5, 0.030), (0.10, 0.070, 5, 0.018), (0.10, 0.026, 7, 0.006)):
            q, t = np.hypot(x, y - h), np.arctan2(y - h, x)
            d = q - (r + k * np.abs(np.sin(n0 * t / 2 + 0.4)))
            f = np.maximum(f, trace(np.abs(d + 0.006), 0.004))
            f = np.maximum(f, trace(d + 0.020) * (0.5 + 0.5 * np.cos(60 * (q - r)) > 0.35) * 0.85)
        for a0, l, e, bx, by in ((62, 0.23, 0.045, 0.02, -0.10), (28, 0.20, 0.040, 0.03, -0.17), (-12, 0.17, 0.034, 0.02, -0.24), (84, 0.16, 0.030, 0.10, 0.18), (118, 0.13, 0.026, 0.05, 0.23)):
            c, sn = math.cos(math.radians(a0)), math.sin(math.radians(a0))
            u, w = (x - bx) * c + (y - by) * sn, -(x - bx) * sn + (y - by) * c
            w = w - 0.5 * u * u / l * (1 if a0 < 90 else -1) * 0.5
            t = np.clip(u / l, 0, 1)
            large = e * np.sin(math.pi * t ** 0.75) * (1 + 0.28 * np.abs(np.sin(7 * math.pi * t)))
            d = np.maximum(np.abs(w) - large, np.maximum(-u, u - l))
            f = np.maximum(f, trace(d) * marche(0.0018, 0.0045, np.abs(w)))
        tige = np.maximum(x - 0.006, np.maximum(y - 0.0, -0.34 - y))
        f = np.maximum(f, trace(tige))
        m = np.maximum(m, f)
    # Le réseau d'ogives relie les fleurs entre elles.
    og = np.minimum(np.abs((U - 0.25 + 0.115 * np.sin(TAU * V) + 0.5) % 1 - 0.5), np.abs((U - 0.75 - 0.115 * np.sin(TAU * V) + 0.5) % 1 - 0.5))
    m = np.maximum(m, trace(np.abs(og - 0.012), 0.0035))
    fibre = bruit(90, 3, 31, (1, 0.35))
    rel = relief(0.00030 * flou(m, 1.6) + 0.000012 * fibre, cote)
    rug = 0.80 - 0.36 * m + 0.025 * fibre
    return rel, rug, np.clip(0.24 + 0.48 * m + 0.035 * fibre + 0.03 * bruit(2, 3, 32), 0, 1), dict(cote=[cote, cote], bas=[0.93, 0.935, 0.94], haut=[1.12, 1.10, 1.07])


def feutre():
    f = sum(bruit(120, 2, 40 + k, e) for k, e in enumerate(((1, 0.22), (0.22, 1), (1, 1))))
    f = f / f.std()
    return relief(0.00006 * f, 0.4), 0.92 + 0.02 * f, normalise(f + 1.2 * bruit(5, 3, 44), 0.5, 0.17), dict(cote=[0.4, 0.4], bas=[0.72] * 3, haut=[1.28] * 3)


def velours():
    a, _, _, _ = rampe(photo("velour_velvet", "couleur"))
    n = nph("velour_velvet")
    ecrase = bruit(3, 3, 51)
    return plus(tuile(n, 2), relief(0.0009 * bruit(3, 2, 52), 0.568)), 0.78 + 0.05 * ecrase, np.clip(tuile(a, 2) * 0.6 + 0.2 + 0.10 * ecrase, 0, 1), dict(cote=[0.568, 0.568], bas=[0.62] * 3, haut=[1.38] * 3)


def cuir():
    a, _, _, _ = rampe(photo("leather_white", "couleur"))
    r = photo("leather_white", "rugosite")[..., 0]
    return force(nph("leather_white"), 1.15), 0.46 + 0.09 * normalise(r, 0, 1) + 0.05 * bruit(3, 3, 61), a, dict(cote=[0.3, 0.3], bas=[0.66] * 3, haut=[1.26] * 3)


def tissu():
    a, _, _, _ = rampe(photo("denim_fabric_04", "couleur"))
    n = nph("denim_fabric_04")
    # Plis : crêtes d'un bruit étiré, comme une étoffe qui tombe.
    b = bruit(2, 2, 71, (1.0, 0.45)) + 0.18 * bruit(6, 2, 72)
    crete = np.exp(-np.abs(b) * 1.1)
    pli = flou(crete, 12)
    pli = (pli - pli.mean()) / pli.std()
    return plus(force(tuile(n, 2), 0.8), relief(0.0034 * pli, 0.546)), 0.84 - 0.03 * pli, np.clip(tuile(a, 2) * 0.60 + 0.20 + 0.07 * pli, 0, 1), dict(cote=[0.546, 0.546], bas=[0.60] * 3, haut=[1.40] * 3)


def laiton():
    raies = bruit(260, 2, 81, (0.03, 1))
    tache = bruit(4, 4, 82)
    patine = marche(0.4, 2.2, tache)
    rug = 0.26 + 0.045 * raies * 0.5 + 0.20 * patine + 0.05 * np.abs(bruit(9, 3, 83))
    return relief(0.000010 * raies + 0.00005 * bruit(7, 3, 84), 0.5), rug, np.clip(0.72 - 0.50 * patine + 0.05 * raies, 0, 1), dict(cote=[0.5, 0.5], bas=[0.42, 0.40, 0.42], haut=[1.18, 1.18, 1.18])


def lisse():
    """Porcelaine, peinture, peau, plastique : presque rien, et c'est ce presque rien qui compte."""
    orange = bruit(28, 3, 91)
    doigt = bruit(4, 4, 92)
    return relief(0.000035 * orange, 0.4), 0.5 + 0.09 * doigt + 0.02 * orange, normalise(bruit(3, 4, 93) + 0.3 * orange, 0.5, 0.15), dict(cote=[0.4, 0.4], bas=[0.86] * 3, haut=[1.14] * 3)


def tuiles_n(nom):
    """Une photo carrée ramenée à N : valeur, teintes, reste, relief, rugosité, creux."""
    a, lo, hi, reste = rampe(redim(photo(nom, "couleur"), N))
    n = redim(photo(nom, "relief"), N)[..., :2] * 2 - 1
    return a, lo, hi, reste, n, redim(photo(nom, "rugosite"), N)[..., 0], redim(photo(nom, "creux"), N)[..., 0]


def pave():
    a, lo, hi, reste, n, r, ao = tuiles_n("cobblestone_floor_08")
    # Dessus polis par les pas, joints pleins de sable : le creux assombrit et ternit.
    creux = marche(0.95, 0.45, ao)
    return force(n, 1.25), np.clip(0.62 + 0.10 * normalise(r, 0, 1) + 0.25 * creux, 0.3, 1), np.clip(a * (1 - 0.65 * creux), 0, 1), dict(cote=[2, 2], bas=lo, haut=hi, reste=reste)


def brique():
    a, lo, hi, reste, n, r, ao = tuiles_n("red_brick_03")
    return force(n, 1.1), np.clip(0.74 + 0.08 * normalise(r, 0, 1), 0.4, 1), np.clip(a * (0.55 + 0.45 * ao), 0, 1), dict(cote=[1.25, 1.25], bas=lo, haut=hi, reste=reste)


def enduit():
    a, lo, hi, reste, n, r, _ = tuiles_n("beige_wall_001")
    # Une façade de ville : coulures sous les pluies, reprises de maçon, fines fissures.
    coule = marche(0.2, 2.0, bruit(9, 3, 101, (1.6, 0.18)))
    reprise = marche(0.7, 1.0, bruit(2, 3, 102))
    fente = np.exp(-np.abs(bruit(3, 3, 103, (0.7, 1.0))) / 0.012) * marche(0.4, 1.4, bruit(2, 2, 104))
    m = 0.62 + 0.10 * normalise(a, 0, 1) - 0.20 * coule + 0.07 * reprise - 0.35 * flou(fente, 0.8) + 0.04 * bruit(4, 4, 105)
    rel = plus(force(n, 1.6), relief(0.0006 * flou(reprise, 3) - 0.0008 * flou(fente, 0.8), 3.0))
    return rel, 0.86 - 0.05 * reprise + 0.03 * bruit(5, 3, 106), np.clip(m, 0, 1), dict(cote=[3, 3], bas=[0.55, 0.53, 0.50], haut=[1.18, 1.18, 1.17])


def beton():
    a, lo, hi, reste, n, r, ao = tuiles_n("concrete_wall_008")
    # Traces d'humidité : plus sombres et un peu plus lisses.
    eau = marche(0.5, 1.6, bruit(3, 4, 111, (1.4, 0.4)))
    return force(n, 1.4), np.clip(0.78 + 0.07 * normalise(r, 0, 1) - 0.22 * eau, 0.3, 1), np.clip(normalise(a, 0.58, 0.13) * ao - 0.20 * eau, 0, 1), dict(cote=[2.71, 2.71], bas=[0.50, 0.51, 0.53], haut=[1.28, 1.27, 1.25])


def faience():
    """Carreaux de métro, 15 × 7,5 cm, émaillés et biseautés, à joints croisés. Chacun penche un peu : c'est ce qui casse les reflets."""
    cu, cv = 8, 16
    q = V * cv
    p = U * cu + 0.5 * (np.floor(q) % 2)
    i, j = np.floor(p).astype(int) % cu, np.floor(q).astype(int)
    fu, fv = (p % 1) * 0.15, (q % 1) * 0.075
    bord = np.minimum(np.minimum(fu, 0.15 - fu), np.minimum(fv, 0.075 - fv))
    corps = marche(0.0012, 0.0022, bord)
    biseau = marche(0.0015, 0.011, bord)
    h = 0.0011 * corps + 0.0016 * biseau + 0.000010 * bruit(22, 3, 121)
    sort = rng.normal(0, 1, (cv, cu, 4))
    sort -= sort.mean((0, 1))
    n = relief(flou(h, 0.6), 1.2)
    n = plus(n, np.stack([sort[j, i, 0], sort[j, i, 1]], -1) * 0.022 * corps[..., None])
    # Émail craquelé par endroits, carreaux un peu plus jaunes, joints gris.
    craque = np.exp(-np.abs(bruit(30, 2, 122)) / 0.03) * marche(0.3, 1.0, bruit(3, 2, 123)) * corps
    m = 0.80 * corps + 0.10 + 0.055 * sort[j, i, 2] * corps - 0.13 * craque + 0.03 * bruit(3, 3, 124)
    rug = 0.13 + 0.62 * (1 - corps) + 0.05 * np.abs(bruit(5, 3, 125)) + 0.10 * marche(0.9, 2.2, bruit(4, 4, 126))
    return n, rug, np.clip(m, 0, 1), dict(cote=[1.2, 1.2], bas=[0.36, 0.37, 0.38], haut=[1.10, 1.10, 1.08])


# Le fil du placage photographié : 0 s'il suit déjà la hauteur de l'image, 1 s'il est couché.
def fil():
    a = rampe(photo("black_walnut_veneer_01", "couleur"))[0]
    return 0 if np.abs(np.diff(a, axis=0)).mean() < np.abs(np.diff(a, axis=1)).mean() else 1


# --- Le même noyer par deux autres voies, pour comparer (docs/ETUDE-3D.md) ------------------------------------

def noyer_code():
    """La formule de woodTextures (common/three/textures.ts), telle quelle : ce que le jeu sait déjà calculer dans la page."""
    def noise(x, y, g, per):
        h = np.random.default_rng(900 + g)
        ny, nx = int(np.ceil(y.max())) + 2, per
        grille = h.random((ny, nx))
        xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = x - xi, y - yi
        u, v = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        c = lambda a, b: grille[(yi + b) % ny, (xi + a) % nx]
        return (c(0, 0) * (1 - u) + c(1, 0) * u) * (1 - v) + (c(0, 1) * (1 - u) + c(1, 1) * u) * v

    def fbm(x, y, o, g, per):
        t, a, n = 0, 0.5, 0
        for k in range(o):
            t, n = t + noise(x * 2 ** k, y * 2 ** k, g + k, per * 2 ** k) * a, n + a
            a *= 0.5
        return t / n

    cernes = 0.5 + 0.5 * np.sin((V * 9 + fbm(U * 3, V * 5, 3, 7, 3) * 1.3) * TAU)
    fibre = fbm(U * 6, V * 120, 3, 21, 6)
    m = np.clip(cernes * 0.45 + fibre * 0.75 - 0.12, 0, 1) * np.where(noise(U * 40, V * 380, 33, 40) > 0.86, 0.72, 1)
    return relief(0.00009 * m, 1.0), 0.36 + 0.10 * (fibre - 0.5), m, dict(cote=[1, 1], bas=[0.62] * 3, haut=[1.38] * 3)


def noyer_blender():
    """Nœuds de Blender : cernes en ondes, fibre en bruit étiré, pores ; cuits sur une plaque. Le bruit se lit sur un tore, pour boucler."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 1
    bpy.ops.mesh.primitive_plane_add(size=1)
    o = bpy.context.object
    mat = bpy.data.materials.new("noyer")
    mat.use_nodes = True
    o.data.materials.append(mat)
    t = mat.node_tree
    t.nodes.clear()
    n = lambda genre, **k: [x := t.nodes.new(genre), [setattr(x, a, v) for a, v in k.items()]][0]
    lie = lambda a, b: t.links.new(a, b)
    uv = n("ShaderNodeSeparateXYZ")
    lie(n("ShaderNodeTexCoord").outputs["UV"], uv.inputs[0])

    def calc(op, a, b=None, c=None):
        x = n("ShaderNodeMath", operation=op)
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                x.inputs[i].default_value = v
            else:
                lie(v, x.inputs[i])
        return x.outputs[0]

    def tore(ru, rv, detail, graine):
        """Bruit 4D sur un tore de rayons ru, rv : il boucle dans les deux sens."""
        a, b = calc("MULTIPLY", uv.outputs[0], TAU), calc("MULTIPLY", uv.outputs[1], TAU)
        v = n("ShaderNodeCombineXYZ")
        lie(calc("MULTIPLY_ADD", calc("COSINE", a), ru, graine), v.inputs[0])
        lie(calc("MULTIPLY", calc("SINE", a), ru), v.inputs[1])
        lie(calc("MULTIPLY", calc("COSINE", b), rv), v.inputs[2])
        q = n("ShaderNodeTexNoise", noise_dimensions="4D")
        lie(v.outputs[0], q.inputs["Vector"])
        lie(calc("MULTIPLY", calc("SINE", b), rv), q.inputs["W"])
        q.inputs["Scale"].default_value = 1
        q.inputs["Detail"].default_value = detail
        return q.outputs[0]

    lent = tore(0.35, 0.9, 3, 3.1)
    cernes = calc("SINE", calc("MULTIPLY", calc("ADD", calc("MULTIPLY", uv.outputs[1], 7.0), calc("MULTIPLY", lent, 3.4)), TAU))
    fibre, pore = tore(0.6, 34, 4, 9.7), tore(3.2, 60, 1, 21.3)
    m = calc("ADD", calc("MULTIPLY_ADD", calc("POWER", calc("MULTIPLY_ADD", cernes, 0.5, 0.5), 0.6), 0.34, 0.10), calc("MULTIPLY", fibre, 0.62))
    m = calc("SUBTRACT", m, calc("MULTIPLY", calc("GREATER_THAN", pore, 0.63), 0.22))
    e, sortie = n("ShaderNodeEmission"), n("ShaderNodeOutputMaterial")
    lie(m, e.inputs["Color"])
    lie(e.outputs[0], sortie.inputs[0])
    im = bpy.data.images.new("cuit", N, N, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    x = n("ShaderNodeTexImage", image=im)
    t.nodes.active = x
    bpy.ops.object.bake(type="EMIT", margin=0)
    b = np.empty(N * N * 4, np.float32)
    im.pixels.foreach_get(b)
    m = np.clip(b.reshape(N, N, 4)[..., 0].astype(float), 0, 1)
    return relief(0.00012 * m, 1.0), 0.42 - 0.12 * m + 0.05 * bruit(3, 3, 1), m, dict(cote=[1, 1], bas=[0.60, 0.56, 0.52], haut=[1.40, 1.42, 1.44])


ESSAIS = [noyer_code, noyer_blender]
COUCHES = [noyer, lambris, moquette, marbre, papier, feutre, velours, cuir, tissu, laiton, lisse, pave, brique, enduit, beton, faience]


MARGE = 16


def ecrit(nom, taille, tuiles, qualite):
    # Le filtre de blocs du WebP bave de quelques pixels : chaque tuile garde autour d'elle une marge de son propre motif.
    t = [np.pad(redim(x, taille), MARGE, mode="wrap") for x in tuiles]
    a = np.concatenate([np.concatenate(t[2:], 1), np.concatenate(t[:2], 1)], 0)  # bas en premier
    im = bpy.data.images.new(nom, a.shape[1], a.shape[0])
    im.colorspace_settings.name = "Non-Color"
    v = np.repeat(a[..., None], 4, 2).astype(np.float32)
    v[..., 3] = 1
    im.pixels.foreach_set(v.ravel())
    # `save`, pas `save_render` : le second applique la conversion d'affichage et change les valeurs.
    im.file_format = "WEBP"
    f = SORTIE / f"{nom}-{taille}.webp"
    im.save(filepath=str(f), quality=qualite)
    bpy.data.images.remove(im)
    # Un relief décalé penche toutes les normales sans rien casser d'évident : on relit ce qu'on vient d'écrire.
    lu = image(f)[..., 0]
    h = lu.shape[0] // 2
    for k, (y, x) in enumerate(((h, 0), (h, h), (0, 0), (0, h))):
        ecart = abs(float(lu[y + MARGE : y + h - MARGE, x + MARGE : x + h - MARGE].mean() - tuiles[k].mean())) * 255
        assert ecart < 1.5, f"{f.name}, tuile {k} : {ecart:.1f} de décalage à la relecture"
    return f.stat().st_size


if __name__ == "__main__":
    SORTIE.mkdir(parents=True, exist_ok=True)
    FIL = fil()
    table = SORTIE / "feuilles.json"
    infos = json.loads(table.read_text()) if table.exists() else {}
    for f in COUCHES + [x for x in ESSAIS if x.__name__ in VOULU]:
        if VOULU and f.__name__ not in VOULU:
            continue
        t = time.time()
        n, r, m, info = f()
        tuiles = [np.clip(n[..., 0] * 0.5 + 0.5, 0, 1), np.clip(n[..., 1] * 0.5 + 0.5, 0, 1), np.clip(r, 0.04, 1), np.clip(m, 0, 1)]
        np.save(SORTIE / f"{f.__name__}.npy", (np.stack(tuiles) * 255).round().astype(np.uint8))
        # Teintes ramenées à une moyenne de 1 : la matière ne change pas la clarté voulue par la direction artistique.
        bas, haut, k = np.array(info["bas"]), np.array(info["haut"]), float(tuiles[3].mean())
        moyen = bas + (haut - bas) * k
        info |= {"bas": (bas / moyen).round(4).tolist(), "haut": (haut / moyen).round(4).tolist()}
        octets = {c: ecrit(f.__name__, c, tuiles, 82) for c in (512, 1024)}
        infos[f.__name__] = info | {"octets": octets}
        print(f"{f.__name__:10} {time.time() - t:5.1f} s  {octets[512] // 1024} Ko en 512, {octets[1024] // 1024} Ko en 1024  mélange {k:.2f}  {info.get('reste', '')}")
    essais = {f.__name__: infos.pop(f.__name__) for f in ESSAIS if f.__name__ in infos}
    if essais:
        (SORTIE / "essais.json").write_text(json.dumps(essais, indent=1, ensure_ascii=False))
    infos = {f.__name__: infos[f.__name__] for f in COUCHES if f.__name__ in infos}
    table.write_text(json.dumps(infos, indent=1, ensure_ascii=False))
