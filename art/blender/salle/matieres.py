"""
Les matières de la grande salle du casino : douze feuilles carrées, chacune avec sa couleur, son relief, sa rugosité, ses creux et son métal.
Les formes (capiton, moulures, caissons) sont modelées en hauteur, puis leur relief et leurs creux en sont tirés ; bois, marbres et velours partent de
photos libres (docs/CREDITS.md), relues ici, jamais publiées telles quelles.

    blender --background --python matieres.py -- [feuille…]
Écrit /atelier/images/<feuille>-<512|1024>.webp (couleur), <feuille>-g-<…>.webp (relief x | relief y / rugosité | creux et métal) et salle.json.
"""
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import OpenImageIO as oiio

SOURCES, SORTIE = Path("/atelier/photos"), Path("/atelier/images")
N, TAU = 1024, math.tau
V, U = np.meshgrid((np.arange(N) + 0.5) / N, (np.arange(N) + 0.5) / N, indexing="ij")  # rang croissant = vers le haut


# --- Outils -------------------------------------------------------------------------------------------------
def photo(nom, carte="diff"):
    b = oiio.ImageBuf(str(SOURCES / nom / f"{carte}.jpg"))
    a = np.asarray(b.get_pixels(oiio.FLOAT))
    a = a if a.ndim == 3 else a[..., None]
    return np.flipud(a if a.shape[2] >= 3 else np.repeat(a[..., :1], 3, 2))[..., :3]


def lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def hexa(h):
    return lin([((h >> k) & 255) / 255 for k in (16, 8, 0)])


def redim(a, n):
    k = a.shape[0] // n
    return a[: n * k, : n * k].reshape(n, k, n, k, *a.shape[2:]).mean((1, 3)) if k > 1 else a


def lum(c):
    return c @ np.array([0.3, 0.55, 0.15])


def flou(a, s, su=None):
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * math.pi ** 2 * ((s * f[:, None]) ** 2 + ((s if su is None else su) * f[None, :]) ** 2))
    return np.fft.ifft2(np.fft.fft2(a) * g).real


def bruit(k, octaves=4, graine=0, etire=(1, 1)):
    """Bruit qui boucle, d'écart-type 1. `k` : motifs par feuille ; `etire` : (u, v)."""
    r = np.random.default_rng(3000 + graine)
    f = np.fft.fftfreq(N) * N
    fu, fv = np.meshgrid(f / etire[0], f / etire[1])
    d = np.hypot(fu, fv)
    p = np.zeros((N, N))
    for o in range(octaves):
        p += 0.55 ** o * np.exp(-((np.log2(np.maximum(d, 1e-3) / (k * 2 ** o))) ** 2) * 2.0) / (k * 2 ** o)
    a = np.fft.ifft2(np.fft.fft2(r.standard_normal((N, N))) * p).real
    return (a - a.mean()) / a.std()


def marche(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def trait(d, w, bord=0.0016):
    """1 à moins de `w` mètres d'une ligne, bord doux."""
    return 1 - marche(w - bord / 2, w + bord / 2, np.abs(d))


def relief(h, cote):
    """Hauteur (m) vers pentes de la normale."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * N / (2 * cote[0])
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * N / (2 * cote[1])
    return -dx, -dy


def creux(h, cote, rayons=(0.004, 0.012, 0.035), force=1.0):
    """Occlusion tirée des hauteurs : ce qui est plus bas que son voisinage, à trois échelles."""
    o = np.zeros((N, N))
    for r in rayons:
        su, sv = r * N / cote[0], r * N / cote[1]
        o += np.clip((flou(h, sv, su) - h) / r, 0, None)
    return np.exp(-o * 1.5 * force)


def mele(a, b, m):
    m = np.asarray(m)[..., None]
    return a * (1 - m) + b * m


def lit(a, x, y):
    """Lit une image qui boucle, x et y en tours."""
    n = a.shape[0]
    x, y = (x % 1) * n - 0.5, (y % 1) * n - 0.5
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    if a.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    c = lambda q, r: a[(j + r) % n, (i + q) % n]
    return (c(0, 0) * (1 - fx) + c(1, 0) * fx) * (1 - fy) + (c(0, 1) * (1 - fx) + c(1, 1) * fx) * fy


class Bois:
    """Un placage photographié : `le_long` du fil et `travers`, en mètres."""
    def __init__(self, nom, cote=1.0, teinte=None, contraste=1.0):
        a = lin(photo(nom))
        g = lum(redim(a, 512))
        self.couche = np.abs(np.diff(g, axis=0)).mean() > np.abs(np.diff(g, axis=1)).mean()  # fil couché
        m = a.mean((0, 1))
        a = m * (a / m) ** contraste
        if teinte is not None:
            a = a * (hexa(teinte) / a.mean((0, 1)))
        self.a, self.cote = a, cote

    def __call__(self, le_long, travers):
        x, y = (le_long, travers) if self.couche else (travers, le_long)
        return lit(self.a, x / self.cote, y / self.cote)


OR, OR_PALE, OR_SOMBRE = hexa(0xD9A752), hexa(0xF0CB85), hexa(0x7D5524)


def dorure(graine=0):
    """Laiton patiné : poli où l'on frotte, bruni ailleurs. Couleur, rugosité."""
    p = marche(-0.2, 2.0, bruit(5, 4, 700 + graine))
    r = bruit(200, 1, 720 + graine)
    return mele(OR, OR_SOMBRE, p * 0.65) * (1 + 0.05 * r[..., None]), 0.24 + 0.22 * p + 0.03 * r


# --- Les feuilles -------------------------------------------------------------------------------------------
# Chacune rend : couleur linéaire, hauteur (m) ou pentes, rugosité, creux, métal, côtés (m).

def tapis():
    """Moquette de casino : grandes écailles Art déco, or et ivoire sur bordeaux et encre. 3 m."""
    c = (3.0, 3.0)
    jx, jy = 0.0011 * bruit(260, 1, 1), 0.0011 * bruit(260, 1, 2)
    x, y = U * 3 + jx, V * 3 + jy
    R, dy = 0.375, 0.25
    r_, a_, rang = np.full((N, N), 9.0), np.zeros((N, N)), np.zeros((N, N))
    # Une écaille couvre celles du rang du dessus : la plus basse qui touche l'emporte.
    pris = np.zeros((N, N), bool)
    for k in range(-2, 13):
        cy = k * dy
        cx = (np.round((x - (k % 2) * R) / (2 * R)) * 2 * R) + (k % 2) * R
        d = np.hypot(x - cx, y - cy)
        ici = (d < R * 1.0) & ~pris
        r_[ici], a_[ici], rang[ici] = d[ici] / R, np.arctan2(y - cy, x - cx)[ici], k
        pris |= ici
    bord, encre, vin, vin2 = hexa(0x3A1018), hexa(0x151A2C), hexa(0x561620), hexa(0x701E28)
    or_, ivoire = hexa(0xB07F37), hexa(0xC9B183)
    couleur = np.broadcast_to(vin, (N, N, 3)).copy()
    t = (a_ / math.pi) % 1
    ray = np.abs(((t * 11) % 1) - 0.5) * 2  # 1 au joint des pétales
    couleur = mele(couleur, vin2, (r_ > 0.80) * 1.0)
    petale = (r_ > 0.40) & (r_ < 0.76)
    couleur = mele(couleur, encre, petale * marche(0.96, 0.90, ray) * (np.floor(t * 11) % 2 == 0))
    couleur = mele(couleur, bord, petale * marche(0.96, 0.90, ray) * (np.floor(t * 11) % 2 == 1))
    fil = lambda at, w: trait((r_ - at) * R, w, 0.004)
    ors = np.maximum.reduce([fil(0.965, 0.0095), fil(0.78, 0.0045), fil(0.40, 0.0045), petale * marche(0.90, 0.97, ray) * 1.0])
    couleur = mele(couleur, or_, ors)
    couleur = mele(couleur, ivoire, fil(0.87, 0.0055))
    # Au cœur, un petit soleil.
    coeur = (r_ < 0.38) * 1.0
    dents = marche(0.0, 0.05, 0.16 + 0.13 * np.abs(np.cos(a_ * 5.5)) - r_)
    couleur = mele(couleur, bord, coeur)
    couleur = mele(couleur, or_, np.maximum(dents * (r_ > 0.09), fil(0.31, 0.0035)))
    couleur = mele(couleur, ivoire, (r_ < 0.07) * 1.0)
    # Le poil : photo de moquette, couché par plaques ; usé et sali par larges taches.
    p = redim(photo("dirty_carpet", "disp")[..., 0], 512)
    poil = lit(p, U * 5, V * 5)
    poil = (poil - poil.mean()) / poil.std()
    couche = bruit(5, 3, 3)
    use = marche(0.5, 2.2, bruit(3, 4, 4))
    couleur = couleur * (1 + 0.20 * poil + 0.09 * couche)[..., None]
    couleur = mele(couleur, np.broadcast_to(lum(couleur)[..., None] * hexa(0xA08872) / lum(hexa(0xA08872)), couleur.shape), 0.30 * use)
    h = 0.0011 * poil + 0.0016 * flou(np.clip(ors + fil(0.87, 0.0055), 0, 1), 1.6) + 0.0010 * flou(couche, 3)
    return couleur, h, 0.94 - 0.06 * use, 0.80 + 0.12 * np.clip(poil, -1, 1), 0 * U, c


def parquet():
    """Point de Hongrie de noyer verni, filet de laiton entre les travées. 1,8 m."""
    c = (1.8, 1.8)
    b1, b2 = Bois("black_walnut_veneer_01"), Bois("black_walnut_veneer_02")
    x, y = U * 1.8, V * 1.8
    col = np.floor(x / 0.3)
    lx = x - col * 0.3
    sens = np.where(col % 2 == 0, 1.0, -1.0)
    s = y + sens * lx * 0.8391 + (sens < 0) * 0.0
    lame = np.floor(s / 0.1)
    fs = (s / 0.1 - lame) * 0.1
    rng = np.random.default_rng(5)
    sort = rng.random((6, 18, 4))[col.astype(int) % 6, lame.astype(int) % 18]
    a = math.radians(40)
    long_, trav = lx / math.cos(a), fs * math.cos(a)
    bois = np.where(sort[..., :1] > 0.45, b1(long_ + sort[..., 1] * 7, trav + sort[..., 2]), b2(long_ + sort[..., 1] * 7, trav + sort[..., 2]))
    bois = bois * hexa(0x6B3F25) / bois.mean((0, 1)) * (0.62 + 0.72 * sort[..., 3:4])
    joint = np.maximum(trait(np.minimum(fs, 0.1 - fs), 0.0007, 0.0012), 0)
    filet = trait(np.minimum(lx, 0.3 - lx), 0.0032, 0.0012)
    dor, rdor = dorure(1)
    use = marche(0.2, 2.0, bruit(3, 4, 11))
    raye = np.exp(-np.abs(bruit(6, 2, 12, (1, 0.25))) / 0.006) * marche(0.5, 1.4, bruit(4, 2, 13))
    couleur = mele(bois * (1 - 0.75 * joint)[..., None] * (1 - 0.18 * use)[..., None], dor, filet)
    couleur = couleur * (1 + 0.35 * raye * (1 - filet))[..., None]
    h = -0.0009 * joint + 0.0006 * (sort[..., 3] - 0.5) * 0.25 + 0.0004 * filet + 0.000014 * bruit(30, 3, 14)
    r = np.where(filet > 0.5, rdor, 0.20 + 0.20 * use + 0.12 * raye + 0.03 * np.abs(bruit(9, 3, 15)) + 0.4 * joint)
    return couleur, h, r, 1 - 0.6 * joint, filet, c


def profil(d, points):
    return np.interp(d, *zip(*points))


def boiserie():
    """Soubassement : cadre de noyer, moulure, filet de laiton, panneau de palissandre appareillé. 1,2 × 0,9 m."""
    c = (1.2, 0.9)
    noyer_, palis = Bois("black_walnut_veneer_01", teinte=0x4E2C1B, contraste=1.2), Bois("rosewood_veneer1", 2.43, contraste=1.25)
    x, y = U * 1.2, V * 0.9
    u0, u1, v0, v1 = 0.075, 1.125, 0.085, 0.815
    dx, dy = np.minimum(x - u0, u1 - x), np.minimum(y - v0, v1 - y)
    d = np.minimum(dx, dy)
    P = [(-0.02, 0), (0, 0), (0.003, 0.006), (0.009, 0.0085), (0.015, 0.006), (0.021, -0.004), (0.027, -0.011), (0.036, -0.013), (0.056, -0.013), (0.0565, -0.012), (0.063, -0.012), (0.0635, -0.013), (0.074, -0.0125), (0.118, -0.001), (0.120, 0.0015), (0.126, 0.002)]
    h = profil(d, P)
    couche = (dy < dx) == (d > 0)
    montant = np.where(d > 0, dx < dy, (x < u0) | (x > u1))
    cadre = np.where(montant[..., None], noyer_(y, x + 0.31), noyer_(x + 0.2, y + 0.67))
    pan = palis(y + 1.37, x - 0.6 + 0.2085 + 0.38 * 2)
    pan = pan * hexa(0x6E3318) / pan.mean((0, 1))
    couleur = mele(cadre, pan, (d > 0.0745) * 1.0)
    filet = ((d > 0.0565) & (d < 0.0635)) * 1.0
    dor, rdor = dorure(2)
    ao = creux(h, c)
    gras = marche(0.3, 2.2, bruit(4, 4, 21))
    crasse = np.clip(1.15 - ao, 0, 1) * marche(0.55, 0.0, V) * 0.8 + np.clip(1 - ao, 0, 1) * 0.6
    couleur = couleur * (1 - 0.62 * crasse)[..., None]
    # Le bas prend les coups de pied : éclats plus clairs, vernis parti.
    coup = marche(1.3, 2.4, bruit(30, 4, 22, (1.6, 0.6))) * marche(0.20, 0.02, V)
    couleur = mele(couleur, hexa(0x7A5236) * np.ones((N, N, 1)), 0.35 * coup * (1 - filet))
    couleur = mele(couleur, dor, filet)
    r = np.where(filet > 0.5, rdor, 0.26 + 0.12 * gras + 0.35 * crasse + 0.3 * coup)
    h = h + 0.00003 * bruit(40, 2, 23) - 0.0004 * coup
    return couleur, h, r, ao, filet, c


def velours():
    """Velours capitonné : losanges hauts, plis pincés au clou de laiton. 0,9 m."""
    c = (0.9, 0.9)
    x, y = U * 0.9, V * 0.9
    p, q = x / 0.225 + y / 0.3, x / 0.225 - y / 0.3
    # Boutons aux coins des losanges ; le tissu tire vers eux.
    p, q = p + 0.012 * bruit(6, 2, 31), q + 0.012 * bruit(6, 2, 32)
    a, b = np.abs(np.sin(math.pi * p)), np.abs(np.sin(math.pi * q))
    h = 0.030 * (np.maximum(a, 1e-4) ** 0.52 * np.maximum(b, 1e-4) ** 0.52)
    ip, iq = np.round(p), np.round(q)
    bx, by = (ip + iq) / 2 * 0.225, (ip - iq) / 2 * 0.3
    rb = np.hypot(x - bx, y - by)
    ab = np.arctan2(y - by, x - bx)
    # Fronces autour du bouton.
    h = h + 0.0022 * np.cos(ab * 9 + 1.5 * bruit(5, 2, 33)) * np.exp(-((rb - 0.026) / 0.018) ** 2)
    h = flou(h, 1.0)
    bouton = marche(0.0100, 0.0088, rb)
    hb = 0.004 + 0.007 * np.sqrt(np.clip(1 - (rb / 0.0098) ** 2, 0, 1))
    h = np.where(rb < 0.0098, hb, h)
    ph = lin(photo("velour_velvet"))
    g = lum(redim(ph, 512))
    tissu = lit(g / g.mean(), U * 3.2, V * 3.2)
    frise = bruit(6, 3, 34)
    ao = creux(h, c, (0.005, 0.014, 0.03), 1.1)
    sommet = marche(0.012, 0.028, h)
    couleur = mele(hexa(0x4A0F19) * np.ones((N, N, 1)), hexa(0x86222F) * np.ones((N, N, 1)), np.clip(0.55 * sommet + 0.10 * frise + 0.2, 0, 1)) * (0.72 + 0.28 * tissu)[..., None]
    couleur = couleur * (0.35 + 0.65 * ao)[..., None]
    dor, rdor = dorure(3)
    couleur = mele(couleur, dor, bouton)
    r = np.where(bouton > 0.5, rdor, 0.80 - 0.10 * sommet + 0.04 * frise)
    return couleur, h, r, ao, bouton, c


def ivoire():
    """Marbre ivoire veiné de gris chaud. 2 m."""
    g = lum(redim(photo("Marble012"), N))
    g = (g - g.mean()) / g.std()
    fin = np.exp(-np.abs(bruit(3, 3, 41)) / 0.02) * marche(-0.2, 1.2, bruit(2, 2, 42))
    t = np.clip(0.55 + 0.16 * np.clip(g, -3, 1.6), 0, 1)
    couleur = mele(hexa(0x8E7B62) * np.ones((N, N, 1)), hexa(0xE4D9C0) * np.ones((N, N, 1)), marche(0.05, 0.72, t))
    couleur = mele(couleur, hexa(0xA9824E) * np.ones((N, N, 1)), 0.45 * flou(fin, 0.8))
    couleur = couleur * (1 + 0.05 * bruit(2, 3, 43))[..., None]
    return couleur, 0.00001 * bruit(50, 2, 44), 0.17 + 0.06 * np.abs(bruit(5, 4, 45)) + 0.05 * (1 - t), 0 * U + 1, 0 * U, (2.0, 2.0)


def portor():
    """Marbre noir veiné d'or. 2 m."""
    g = lum(redim(photo("Marble016"), N))
    t = np.clip((g - np.percentile(g, 40)) / (np.percentile(g, 99.6) - np.percentile(g, 40)), 0, 1)
    couleur = np.stack([np.interp(t, [0, 0.25, 0.55, 1], [hexa(h)[k] for h in (0x100E10, 0x241E1C, 0x8A6230, 0xE2BE7C)]) for k in range(3)], -1)
    couleur = couleur * (1 + 0.12 * bruit(3, 3, 51))[..., None]
    return couleur, 0.00001 * bruit(60, 2, 52), 0.11 + 0.05 * np.abs(bruit(6, 4, 53)) + 0.05 * t, 0 * U + 1, 0 * U, (2.0, 2.0)


def noyer():
    """Noyer verni, fil couché le long de u. 1 m."""
    b = Bois("black_walnut_veneer_01", teinte=0x55301D, contraste=1.25)
    couleur = b(U, V)
    use = marche(0.3, 2.2, bruit(3, 4, 61))
    g = lum(couleur) / lum(couleur).mean()
    return couleur * (1 - 0.15 * use)[..., None], 0.00006 * (g - 1), 0.25 + 0.16 * use + 0.03 * np.abs(bruit(12, 3, 62)), 0 * U + 1, 0 * U, (1.0, 1.0)


#: Bandes de la feuille « moulures », en mètres : bas, haut. Les mêmes dans kit.py.
BANDES = dict(frise=(0.0, 0.2), chevron=(0.2, 0.32), oves=(0.32, 0.4), perles=(0.4, 0.46), cannelures=(0.46, 0.56), poli=(0.56, 0.60), mat=(0.60, 0.64), frange=(0.64, 0.80), bordure=(0.80, 1.0))


def moulures():
    """Neuf bandes qui courent le long de u : frises, oves, perles, laiton, frange, bordure de tapis. 2 × 1 m."""
    c = (2.0, 1.0)
    x, y = U * 2.0, V * 1.0
    h, met = np.zeros((N, N)), np.zeros((N, N))
    n1 = Bois("black_walnut_veneer_01", teinte=0x45271A, contraste=1.2)
    couleur = n1(x, y)
    rug = np.full((N, N), 0.30)
    dor, rdor = dorure(7)
    dans = lambda nom: (y >= BANDES[nom][0]) & (y < BANDES[nom][1])
    ly = lambda nom: y - BANDES[nom][0]
    lisse = lambda d, w: np.sqrt(np.clip(1 - (d / w) ** 2, 0, 1))
    # Frise : palmettes en éventail, tous les 20 cm, dorées sur noyer.
    m, b = dans("frise"), ly("frise")
    px = ((x / 0.2) % 1 - 0.5) * 0.2
    r, a = np.hypot(px, b - 0.028), np.arctan2(px, b - 0.028)
    feuille = np.abs(np.cos(a * 4.5)) ** 0.7
    f = 0.011 * feuille * marche(0.142, 0.128, r + 0.018 * (1 - feuille)) * marche(0.018, 0.034, r) * (np.abs(a) < 1.62) * (0.45 + 0.55 * r / 0.14)
    f = np.maximum(f, 0.012 * lisse(r, 0.017))
    q = ((x / 0.2 + 0.5) % 1 - 0.5) * 0.2
    f = np.maximum(f, 0.009 * lisse(np.hypot(q, (b - 0.125) * 0.62), 0.019))
    f = np.maximum(f, 0.007 * lisse(np.hypot(q * 0.9, (b - 0.066) * 0.5), 0.012))
    for yy, w in ((0.012, 0.007), (0.188, 0.007)):
        f = np.maximum(f, 0.008 * lisse(b - yy, w))
    h, met = np.where(m, f, h), np.where(m, marche(0.0006, 0.0022, f), met)
    # Chevrons : trois filets brisés.
    m, b = dans("chevron"), ly("chevron")
    zz = np.abs(((x / 0.1) % 1) - 0.5) * 0.1
    f = np.zeros((N, N))
    for k in range(-1, 4):
        f = np.maximum(f, 0.005 * lisse(b - 0.004 - k * 0.030 - zz * 0.9, 0.0062))
    f = np.where((b > 0.014) & (b < 0.106), f, 0)
    for yy in (0.007, 0.113):
        f = np.maximum(f, 0.006 * lisse(b - yy, 0.006))
    h, met = np.where(m, f, h), np.where(m, marche(0.0006, 0.002, f), met)
    # Oves et dards.
    m, b = dans("oves"), ly("oves")
    px = ((x / 0.0625) % 1 - 0.5) * 0.0625
    e = np.hypot(px / 0.019, (b - 0.045) / 0.030)
    f = np.maximum(0.014 * lisse(e, 1.0), 0.006 * marche(1.38, 1.25, e) * marche(1.10, 1.2, e))
    q = ((x / 0.0625 + 0.5) % 1 - 0.5) * 0.0625
    f = np.maximum(f, 0.008 * marche(0.0045, 0.001, np.abs(q) - 0.004 * marche(0.01, 0.06, b)) * (b > 0.008) * (b < 0.07))
    f = np.maximum(f, 0.007 * lisse(b - 0.006, 0.006))
    h, met = np.where(m, f, h), np.where(m, 1.0, met)
    # Perles.
    m, b = dans("perles"), ly("perles")
    px = ((x / 0.04) % 1 - 0.5) * 0.04
    f = np.maximum(0.015 * lisse(np.hypot(px, b - 0.030), 0.0165), 0.004 * lisse(b - 0.030, 0.007))
    for yy in (0.006, 0.054):
        f = np.maximum(f, 0.006 * lisse(b - yy, 0.006))
    h, met = np.where(m, f, h), np.where(m, 1.0, met)
    # Cannelures verticales de laiton, creux de noyer.
    m = dans("cannelures")
    px = ((x / 0.025) % 1 - 0.5) * 0.025
    f = 0.008 * lisse(px, 0.0095)
    h, met = np.where(m, f, h), np.where(m, marche(0.001, 0.003, f), met)
    # Laitons unis.
    for nom, w in (("poli", 0.0), ("mat", 0.25)):
        m = dans(nom)
        h, met = np.where(m, 0.0, h), np.where(m, 1.0, met)
        rdor = np.where(m, rdor * (0.6 if nom == "poli" else 1) + w, rdor)
    # Frange : galon tressé, puis fils qui pendent.
    m, b = dans("frange"), ly("frange")
    galon = b > 0.105
    tresse = np.abs(np.sin(x / 0.018 * math.pi + b * 160)) * np.abs(np.sin(x / 0.018 * math.pi - b * 160))
    fils = np.abs(np.sin(x / 0.009 * math.pi + 0.35 * bruit(30, 2, 71)))
    f = np.where(galon, 0.006 + 0.004 * tresse, 0.006 * fils)
    h = np.where(m, f, h)
    met = np.where(m, 0, met)
    soie = mele(hexa(0x5B3A18) * np.ones((N, N, 1)), hexa(0xC4934A) * np.ones((N, N, 1)), np.where(galon, 0.35 + 0.65 * tresse, 0.15 + 0.85 * fils * (0.75 + 0.25 * bruit(60, 1, 72, (1, 0.05)))))
    couleur = np.where(m[..., None], np.clip(soie, 0, 1), couleur)
    rug = np.where(m, 0.62, rug)
    ao = creux(h, c, (0.003, 0.009, 0.02), 1.25)
    couleur = mele(couleur * (0.3 + 0.7 * ao)[..., None], dor * (0.45 + 0.55 * ao)[..., None], met)
    rug = mele(rug[..., None], np.clip(rdor + 0.25 * (1 - ao), 0, 1)[..., None], met)[..., 0]
    # Bordure de tapis : filets or, dents d'encre.
    m, b = dans("bordure"), ly("bordure")
    dents = np.abs(((x / 0.1) % 1) - 0.5) * 2
    t = np.broadcast_to(hexa(0x151A2C), (N, N, 3)).copy()
    t = mele(t, hexa(0x701E28), (b > 0.05) * marche(0.0, 0.06, (b - 0.055) / 0.09 - dents) + (b < 0.03) + (b > 0.165) * 1.0)
    t = mele(t, hexa(0xB07F37), np.maximum.reduce([trait(b - 0.034, 0.004, 0.003), trait(b - 0.162, 0.005, 0.003), trait((b - 0.055 - dents * 0.09) * 0.45, 0.003, 0.003) * (b > 0.045) * (b < 0.15)]))
    t = mele(t, hexa(0xC9B183), trait(b - 0.186, 0.003, 0.003))
    p = redim(photo("dirty_carpet", "disp")[..., 0], 512)
    poil = lit(p, x / 0.6, y / 0.6)
    poil = (poil - poil.mean()) / poil.std()
    couleur = np.where(m[..., None], t * (1 + 0.2 * poil)[..., None], couleur)
    h, met, rug, ao = np.where(m, 0.0011 * poil, h), np.where(m, 0, met), np.where(m, 0.94, rug), np.where(m, 0.85, ao)
    return couleur, h, rug, ao, met, c


def damas():
    """Soie murale : ogives et palmettes satinées, ton sur ton, vieil or. 0,8 m."""
    c = (0.8, 0.8)
    m = np.zeros((N, N))
    for cx, cy in ((0.5, 0.25), (0.0, 0.75)):
        x, y = ((U - cx + 0.5) % 1 - 0.5) * 0.8, ((V - cy + 0.5) % 1 - 0.5) * 0.8
        r, a = np.hypot(x, y + 0.11), np.arctan2(x, y + 0.11)
        for r0, r1, n in ((0.05, 0.235, 11), (0.03, 0.125, 7)):
            f = np.abs(np.cos(a * n / 2)) ** 0.5
            bout = r1 * (0.80 + 0.20 * np.cos(a)) - 0.022 * (1 - f)
            fe = marche(0.05, 0.22, f) * marche(bout, bout - 0.006, r) * marche(r0, r0 + 0.006, r) * (np.abs(a) < 1.35)
            m = np.where(r < r1 * 0.62, np.maximum(m * (r > 0.128), fe), np.maximum(m, fe)) if n == 7 else np.maximum(m, fe)
        m = np.maximum(m, marche(0.021, 0.018, np.hypot(x, y + 0.11)))
        og = 0.2 * np.cos(np.clip(y / 0.4, -1, 1) * math.pi / 2)
        for w, e in ((0.0, 0.0045), (0.014, 0.0016)):
            m = np.maximum(m, trait((np.abs(x) - og + w) * 0.75, e, 0.003) * (np.abs(y) < 0.4))
    fil_ = bruit(180, 1, 81, (1, 0.06)) * 0.5 + bruit(180, 1, 82, (0.06, 1)) * 0.5
    passe = bruit(2, 3, 83)
    couleur = mele(hexa(0x7A5A34) * np.ones((N, N, 1)), hexa(0xC29A5C) * np.ones((N, N, 1)), np.clip(0.18 + 0.66 * m + 0.05 * fil_, 0, 1)) * (1 + 0.07 * passe + 0.05 * fil_)[..., None]
    # Auréoles d'humidité et de fumée : la salle a servi.
    couleur = couleur * (1 - 0.22 * marche(0.7, 2.4, bruit(2, 4, 84)))[..., None]
    return couleur, 0.00035 * flou(m, 1.4) + 0.00003 * fil_, 0.66 - 0.26 * m + 0.03 * fil_, 0.92 + 0.08 * m, 0 * U, c


def caisson():
    """Plafond : un caisson de stuc ivoire à ressauts, filets dorés, soleil au centre. 2,4 m."""
    c = (2.4, 2.4)
    x, y = (U - 0.5) * 2.4, (V - 0.5) * 2.4
    d = 1.2 - np.maximum(np.abs(x), np.abs(y))
    h = profil(d, [(0, 0), (0.03, 0), (0.035, -0.012), (0.075, -0.016), (0.10, -0.045), (0.115, -0.05), (0.15, -0.05), (0.155, -0.043), (0.175, -0.043), (0.18, -0.05), (0.33, -0.052), (0.35, -0.040), (0.375, -0.038), (0.395, -0.052), (2, -0.054)])
    r, a = np.hypot(x, y), np.arctan2(y, x)
    # Le soleil : seize rayons, deux couronnes.
    ray = np.abs(np.cos(a * 8))
    lon = 0.56 + 0.12 * (np.cos(a * 8 + math.pi / 2 * 0) > 0)
    s = 0.030 * ray ** 0.8 * marche(lon, lon - 0.05, r + 0.10 * (1 - ray)) * marche(0.15, 0.19, r) * (0.45 + 0.55 * (1 - r / 0.68))
    s = np.maximum(s, 0.034 * np.sqrt(np.clip(1 - (r / 0.10) ** 2, 0, 1)))
    s = np.maximum(s, 0.022 * np.sqrt(np.clip(1 - ((r - 0.145) / 0.020) ** 2, 0, 1)))
    s = np.maximum(s, 0.012 * np.sqrt(np.clip(1 - ((r - 0.72) / 0.012) ** 2, 0, 1)))
    s = np.maximum(s, 0.010 * np.sqrt(np.clip(1 - ((r - 0.76) / 0.006) ** 2, 0, 1)))
    # Écoinçons : un éventail dans chaque angle.
    ex, ey = 0.79 - np.abs(x), 0.79 - np.abs(y)
    re, ae = np.hypot(ex, ey), np.arctan2(ey, ex)
    e = 0.016 * np.abs(np.cos(ae * 8)) ** 0.7 * marche(0.21, 0.195, re) * marche(0.03, 0.05, re) * (ex > 0) * (ey > 0)
    s = np.maximum(s, e)
    h = h + s
    or_ = np.maximum(marche(0.002, 0.006, s), ((d > 0.153) & (d < 0.177)) | ((d > 0.345) & (d < 0.38)))
    ao = creux(h, c, (0.012, 0.035, 0.09), 1.2)
    stuc = mele(hexa(0x4A3022) * np.ones((N, N, 1)), hexa(0x5E2A26) * np.ones((N, N, 1)), (d > 0.18) * (d < 0.34) * 1.0)
    fond = hexa(0x23243A) * np.ones((N, N, 1))
    stuc = mele(stuc, fond, (d > 0.39) * 1.0)
    fume = marche(0.2, 2.2, bruit(2, 4, 91))
    couleur = stuc * (1 + 0.08 * bruit(6, 3, 92) - 0.25 * fume)[..., None] * (0.4 + 0.6 * ao)[..., None]
    dor, rdor = dorure(9)
    couleur = mele(couleur, dor * (0.5 + 0.5 * ao)[..., None], or_)
    return couleur, h, np.where(or_ > 0.5, rdor + 0.06, 0.62), ao, or_ * 1.0, c


def vitrail():
    """La verrière : éventails d'ambre, de rubis et de crème dans la nuit, serti de plomb. 3,4 m. La couleur est la lumière qui passe."""
    c = (3.4, 3.4)
    x, y = (U - 0.5) * 3.4, V * 3.4
    plomb = np.zeros((N, N))
    nuit = mele(hexa(0x16233F) * np.ones((N, N, 1)), hexa(0x2C4470) * np.ones((N, N, 1)), np.clip(0.5 + 0.25 * bruit(3, 3, 101), 0, 1))
    r, a = np.hypot(x, y - 0.12), np.arctan2(y - 0.12, x)
    t = np.clip(a / math.pi, 0, 0.9999)
    verre = nuit.copy()
    rng = np.random.default_rng(8)
    ton = lambda i, j: rng_t[(i * 7 + j * 3) % 64]
    rng_t = 0.75 + 0.5 * rng.random(64)
    # Trois couronnes d'éventail, de plus en plus fendues.
    for r0, r1, n, cs in ((0.0, 0.42, 1, (0xE8C98E,)), (0.42, 0.95, 9, (0xC8842E, 0x8C1F22)), (0.95, 1.45, 18, (0xE2B45C, 0xEAD9B0, 0xB9601F)), (1.45, 1.66, 18, (0x7A1A20, 0xC8842E))):
        z = (r >= r0) & (r < r1) & (y > 0.12)
        i = np.floor(t * n).astype(int)
        for k, h in enumerate(cs):
            zz = z & (i % len(cs) == k)
            verre[zz] = (hexa(h) * ton(i, int(r0 * 10))[..., None])[zz]
        plomb = np.maximum(plomb, trait(r - r1, 0.011, 0.006) * (y > 0.10))
        if n > 1:
            da = np.abs((t * n) % 1 - 0.5)
            plomb = np.maximum(plomb, z * marche(0.007 + 0.003, 0.006, (0.5 - da) * math.pi / n * np.maximum(r, 0.2)))
    # Le ciel : grands carreaux, et une bordure de rubis.
    ciel = (r > 1.66) | (y < 0.12)
    for g in (np.abs((x / 0.85 + 0.5) % 1 - 0.5) * 0.85, np.abs((y / 0.85 + 0.5) % 1 - 0.5) * 0.85):
        plomb = np.maximum(plomb, ciel * trait(g, 0.008, 0.006))
    bord = np.minimum(1.7 - np.abs(x), np.minimum(y, 3.4 - y))
    b = (bord < 0.11) & (bord > 0.03)
    verre[b] = (hexa(0xA8742C) * (0.7 + 0.6 * (np.floor((x + y) / 0.17) % 2))[..., None])[b]
    plomb = np.maximum.reduce([plomb, trait(bord - 0.11, 0.009, 0.006), (bord < 0.034) * 1.0, trait(y - 0.12, 0.010, 0.006) * (np.abs(x) < 1.66)])
    verre = verre * (1 + 0.13 * bruit(9, 3, 102) + 0.06 * bruit(40, 2, 103))[..., None]
    couleur = mele(verre, hexa(0x15110F) * np.ones((N, N, 1)), plomb)
    return couleur, 0.004 * flou(plomb, 1.2) + 0.0009 * bruit(14, 3, 104), 0.16 + 0.5 * plomb, 1 - 0.2 * plomb, 0 * U, c


def jeu():
    """Drap de jeu imprimé (2 × 1 m, en bas), cuir fauve (en haut à gauche), tableaux et cartes. 2 m."""
    c = (2.0, 2.0)
    x, y = U * 2, V * 2
    drap = hexa(0x5A1420) * np.ones((N, N, 1))
    or_ = hexa(0xD0A050)
    m = np.zeros((N, N))
    X, Y = x - 1.0, y - 1.62
    r, a = np.hypot(X, Y), np.arctan2(X, -Y)
    for rr, w in ((0.86, 0.004), (0.84, 0.0015), (1.06, 0.004), (1.04, 0.0015)):
        m = np.maximum(m, trait(r - rr, w, 0.003) * (np.abs(a) < 0.92))
    # Sept places : un cadre arrondi, un losange.
    for k in range(7):
        t = (k - 3) * 0.27
        cx, cy = 1.0 + 1.24 * math.sin(t), 1.62 - 1.24 * math.cos(t)
        lx, ly = (x - cx) * math.cos(t) + (y - cy) * math.sin(t), -(x - cx) * math.sin(t) + (y - cy) * math.cos(t)
        d = np.hypot(np.maximum(np.abs(lx) - 0.045, 0), np.maximum(np.abs(ly) - 0.07, 0)) - 0.02
        m = np.maximum(m, trait(d, 0.0035, 0.003))
        m = np.maximum(m, marche(0.027, 0.024, np.abs(lx) * 1.5 + np.abs(ly)) * marche(0.014, 0.017, np.abs(lx) * 1.5 + np.abs(ly)))
    # Entre les arcs, une frise de petits soleils.
    ta = (a / 0.105) % 1 - 0.5
    rs = np.hypot(ta * 0.105 * r, r - 0.95)
    m = np.maximum(m, (np.abs(a) < 0.88) * np.maximum(marche(0.012, 0.009, rs), trait(rs - 0.026, 0.0022, 0.003)))
    laine = bruit(170, 2, 111)
    use = marche(0.4, 2.0, bruit(4, 4, 112))
    couleur = mele(drap * (1 + 0.10 * laine + 0.08 * bruit(4, 3, 113))[..., None], or_ * np.ones((N, N, 1)), m * (0.80 - 0.35 * use))
    h, rug, met = 0.00012 * laine, np.full((N, N), 0.93), np.zeros((N, N))
    haut = y > 1.0
    # Cuir fauve.
    z = haut & (x < 1.0)
    grain = redim(photo("leather_red_02", "rough")[..., 0], 512)
    g = lit((grain - grain.mean()) / grain.std(), x / 0.6, y / 0.6)
    cuir = hexa(0x5A2A18) * (1 + 0.16 * g + 0.10 * bruit(5, 3, 114))[..., None]
    couleur, h, rug = np.where(z[..., None], cuir, couleur), np.where(z, 0.00012 * g, h), np.where(z, 0.42 + 0.06 * g, rug)
    # Quatre tableaux abstraits, 50 cm : la nuit, une danseuse, un paquebot, des cartes.
    def tableau(i, j):
        return (x >= 1 + i * 0.5) & (x < 1.5 + i * 0.5) & (y >= 1 + j * 0.5) & (y < 1.5 + j * 0.5), ((x - 1) / 0.5 - i), ((y - 1) / 0.5 - j)
    pal = [hexa(h) for h in (0x1B2238, 0xB4863F, 0xD9C8A4, 0x7A1F28, 0x3B2230, 0xC05A30)]
    toile = np.zeros((N, N, 3)) + pal[0]
    z, u, v = tableau(0, 0)
    q = np.hypot(u - 0.5, v - 0.72)
    toile = np.where(z[..., None], pal[0], toile)
    for k, rr in enumerate((0.42, 0.33, 0.24, 0.15)):
        toile = np.where((z & (q < rr))[..., None], pal[[4, 3, 5, 1][k]], toile)
    for k in range(9):
        hb = 0.12 + 0.32 * ((k * 37) % 11) / 11
        toile = np.where((z & (u > k / 9) & (u < k / 9 + 0.092) & (v < hb))[..., None], pal[0] * (0.5 + 0.09 * k), toile)
        toile = np.where((z & (np.abs(u - k / 9 - 0.045) < 0.008) & (v < hb - 0.03) & ((v * 40) % 2 < 1))[..., None], pal[1], toile)
    z, u, v = tableau(1, 0)
    toile = np.where(z[..., None], pal[3] * (0.6 + 0.6 * v[..., None]), toile)
    for k in range(7):
        aa = np.arctan2(u - 0.5, v - 0.05)
        toile = np.where((z & (np.abs(aa - (k - 3) * 0.2) < 0.06) & (np.hypot(u - 0.5, v - 0.05) < 0.86))[..., None], pal[[1, 2, 5][k % 3]], toile)
    toile = np.where((z & (np.hypot((u - 0.5) / 0.09, (v - 0.80) / 0.11) < 1))[..., None], pal[2], toile)
    toile = np.where((z & (np.hypot((u - 0.5) / 0.20, (v - 0.36) / 0.34) < 1))[..., None], pal[0], toile)
    z, u, v = tableau(0, 1)
    toile = np.where(z[..., None], mele(pal[5] * np.ones((N, N, 1)), pal[1] * np.ones((N, N, 1)), np.clip(v, 0, 1)), toile)
    toile = np.where((z & (v < 0.26 + 0.02 * np.sin(u * 40)))[..., None], pal[0], toile)
    toile = np.where((z & (v > 0.22) & (v < 0.62) & (np.abs(u - 0.5) < 0.05 + 0.55 * (v - 0.22)))[..., None], pal[4] * 0.4, toile)
    for k in (-0.1, 0.0, 0.1):
        toile = np.where((z & (v > 0.6) & (v < 0.82) & (np.abs(u - 0.5 - k) < 0.03))[..., None], pal[3], toile)
    z, u, v = tableau(1, 1)
    # Seize petites images de 12,5 cm : cartes, dos, jetons, papier.
    i, j = np.floor(u * 4), np.floor(v * 4)
    fu, fv = u * 4 - i, v * 4 - j
    toile = np.where(z[..., None], pal[2] * 1.05, toile)
    carte = z & (j >= 2)
    bordc = np.minimum(np.minimum(fu, 1 - fu), np.minimum(fv, 1 - fv))
    dos = carte & (i == 3)
    toile = np.where((dos & (bordc > 0.05))[..., None], pal[3], toile)
    toile = np.where((dos & (bordc > 0.09) & ((np.abs((fu * 6) % 1 - 0.5) + np.abs((fv * 6) % 1 - 0.5)) < 0.28))[..., None], pal[1], toile)
    face = carte & (i < 3)
    rouge = (i + j) % 2 == 0
    enc = np.where(rouge[..., None], hexa(0xA01C22), hexa(0x15131A))
    for sx, sy in ((0.3, 0.72), (0.7, 0.72), (0.3, 0.28), (0.7, 0.28), (0.5, 0.5)):
        toile = np.where((face & (np.abs(fu - sx) * 1.25 + np.abs(fv - sy) < 0.11))[..., None], enc, toile)
    jet = z & (j < 2)
    rj, aj = np.hypot(fu - 0.5, fv - 0.5), np.arctan2(fv - 0.5, fu - 0.5)
    teintes = np.stack([hexa(h) for h in (0x8E1F27, 0x23315C, 0xC08A34, 0x1B181C, 0xD9C8A4, 0x5B2A4A, 0x8A4A22, 0x3A3F4A)])[(i + 4 * j).astype(int) % 8]
    toile = np.where((jet & True)[..., None], teintes, toile)
    toile = np.where((jet & (rj > 0.36) & ((aj / TAU * 8) % 1 < 0.42))[..., None], pal[2], toile)
    toile = np.where((jet & (np.abs(rj - 0.30) < 0.018))[..., None], pal[1], toile)
    z = haut & (x >= 1.0)
    touche = bruit(50, 2, 115, (1, 0.4))
    couleur = np.where(z[..., None], toile * (1 + 0.07 * touche)[..., None], couleur)
    h, rug = np.where(z, 0.00010 * touche, h), np.where(z, 0.5, rug)
    return couleur, h, rug, 0 * U + 1, met, c


FEUILLES = [tapis, parquet, boiserie, velours, ivoire, portor, noyer, moulures, damas, caisson, vitrail, jeu]


# --- Écriture -----------------------------------------------------------------------------------------------
MARGE = 16


def webp(f, a, q):
    a = np.ascontiguousarray(np.flipud(np.clip(a, 0, 1)).astype(np.float32))
    spec = oiio.ImageSpec(a.shape[1], a.shape[0], 3, oiio.UINT8)
    spec.attribute("compression", f"webp:{q}")
    spec.attribute("oiio:ColorSpace", "sRGB")
    o = oiio.ImageOutput.create(str(f))
    o.open(str(f), spec)
    o.write_image(a)
    o.close()
    return f.stat().st_size


def ecrit(f):
    t = time.time()
    couleur, h, r, ao, met, c = f()
    nx, ny = relief(h, c)
    l = np.sqrt(nx * nx + ny * ny + 1)
    # Creux et métal dans un seul canal : 0 à 0,6 pour les creux d'une matière mate ; au-dessus de 0,8, du métal.
    mix = np.where(met > 0.5, 0.80 + 0.20 * np.clip(ao, 0, 1), 0.60 * np.clip(ao, 0, 1))
    gris = [nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, np.clip(r, 0.05, 1), mix]
    couleur = np.clip(couleur, 0, 1)
    poids = {}
    for n in (1024, 512):
        poids[n] = [webp(SORTIE / f"{f.__name__}-{n}.webp", srgb(redim(couleur, n)), 84)]
        p = [np.pad(redim(x, n), MARGE, mode="wrap") for x in gris]
        g = np.concatenate([np.concatenate(p[2:], 1), np.concatenate(p[:2], 1)], 0)
        poids[n].append(webp(SORTIE / f"{f.__name__}-g-{n}.webp", np.repeat(g[..., None], 3, 2), 72))
    moyen = couleur.mean((0, 1))
    print(f"{f.__name__:10} {time.time() - t:4.1f} s  Ko 1024 : {poids[1024][0] // 1024} + {poids[1024][1] // 1024} ; 512 : {poids[512][0] // 1024} + {poids[512][1] // 1024} ; clarté {lum(moyen):.3f}", flush=True)
    return dict(cote=list(c), moyen=[round(float(v), 4) for v in moyen])


if __name__ == "__main__":
    voulu = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    table = SORTIE / "salle.json"
    infos = json.loads(table.read_text()) if table.exists() else {}
    for f in FEUILLES:
        if not voulu or f.__name__ in voulu:
            infos[f.__name__] = ecrit(f)
    table.write_text(json.dumps({f.__name__: infos[f.__name__] for f in FEUILLES if f.__name__ in infos}, indent=1) + "\n")
