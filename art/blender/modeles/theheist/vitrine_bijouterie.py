"""
Vitrine de la bijouterie : passage de 5,50 m, de 0,50 à 2,60 m, mur de 0,30. Origine : au bas du passage (à 0,50 m du
sol), au milieu, comme le jeu pose ses passages ; le soubassement descend jusqu'au sol. La rue est à l'avant (+x).
`fermee` (trois baies, châssis coulissant au milieu, enseigne), `ouverte` (châssis glissé sur la baie de gauche),
`cassee` (éclats dans les feuillures, meneaux arrachés, enseigne pendue à une chaîne, verre au sol).

Le verre n'est pas dans le modèle : le jeu pose sa vitre, qu'on voit au travers.
"""

import random

import bmesh

from tripot.couleurs import ACIER, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BOIS = Peinture(0x2F4A3E, usure=0.5)
PANNEAU = Peinture(0x24382F, usure=0.35)
PIERRE = Peinture(0x4A4744, usure=0.4)
ENSEIGNE = Peinture(0x17221D, usure=0.3)
PIERRERIE = Peinture(0xCFE8F4, brille=1.0, usure=0.1)
ECLAT = Peinture(0x9CC4D4, brille=1.0, usure=0)
ECLAT_SOMBRE = Peinture(0x6E97AA, brille=1.0, usure=0)

L = 2.75  # demi-largeur
SOL, APPUI, HAUT = -0.50, 0.03, 2.10
M = L - 0.10 - (2 * L - 0.20) / 3  # axe des meneaux
IMPOSTE = 1.66


def soubassement(m):
    m.boite(0.34, 2 * L, 0.08, PIERRE, at=(0, 0, SOL), b=0.008, pied=True)
    m.boite(0.31, 2 * L, 0.45, BOIS, at=(0, 0, SOL + 0.075), b=0, pied=True)
    for x in (0.160, -0.160):
        for k in range(4):
            y = -L + 2 * L * (k + 0.5) / 4
            m.boite(0.016, 1.10, 0.27, PANNEAU, at=(x, y, SOL + 0.15), b=0.006 if x > 0 else 0, pied=True)
            m.boite(0.008, 0.90, 0.018, LAITON, at=(x * 1.052, y, SOL + 0.275), b=0, pied=True)
    m.boite(0.37, 2 * L, 0.055, BOIS, at=(0, 0, APPUI - 0.055), b=0.014, pied=True)


def bati(m):
    for s in (1, -1):
        m.boite(0.16, 0.10, HAUT - APPUI, BOIS, at=(0, s * (L - 0.05), APPUI), b=0.014, pied=True)
        m.boite(0.19, 0.12, 0.14, BOIS, at=(0, s * (L - 0.06), APPUI), b=0.012, pied=True)
    m.boite(0.17, 2 * L - 0.20, 0.11, BOIS, at=(0, 0, HAUT - 0.11), b=0.012, pied=True)
    m.boite(0.10, 2 * L - 0.20, 0.035, LAITON, at=(0, 0, APPUI), b=0.008, pied=True)


def meneau(m, y, z0=APPUI, z1=HAUT - 0.10):
    m.boite(0.085, 0.055, z1 - z0, BOIS, at=(0, y, z0), b=0.010, pied=True)
    m.boite(0.094, 0.012, z1 - z0 - 0.02, LAITON, at=(0, y, z0 + 0.01), b=0, pied=True)


def traverse(m, y0, y1):
    m.boite(0.060, y1 - y0, 0.040, BOIS, at=(0, (y0 + y1) / 2, IMPOSTE), b=0.008, pied=True)


def chassis(m, y, x):
    """Le châssis coulissant : cadre de laiton et sa poignée."""
    l, z0, z1 = 2 * M - 0.075, APPUI + 0.04, IMPOSTE - 0.005
    for s in (1, -1):
        m.boite(0.030, 0.035, z1 - z0, LAITON, at=(x, y + s * (l / 2 - 0.018), z0), b=0.006, pied=True)
    for z in (z0, z1 - 0.035):
        m.boite(0.028, l - 0.07, 0.035, LAITON, at=(x, y, z), b=0.006, pied=True)
    for k in (1, -1):
        m.boite(0.026, 0.028, 0.24, ACIER, at=(x + k * 0.028, y + l / 2 - 0.09, 0.72), b=0.008, pied=True)


def chaine(m, y, z1, z0, x=0.19):
    n = max(1, round((z1 - z0) / 0.035))
    for i in range(n):
        m.boite(0.008 if i % 2 else 0.018, 0.018 if i % 2 else 0.008, 0.042, LAITON, at=(x, y, z0 + (z1 - z0) * i / n), b=0, pied=True)


def enseigne(m):
    """Plaque au diamant ; repère au milieu de son bord haut."""
    m.boite(0.035, 2.10, 0.27, ENSEIGNE, at=(0, 0, -0.27), b=0.012, pied=True)
    for z in (-0.028, -0.256):
        m.boite(0.010, 1.98, 0.012, LAITON, at=(0.020, 0, z), b=0, pied=True)
    m.boite(0.014, 0.135, 0.135, PIERRERIE, at=(0.022, 0, -0.135), rot=(45, 0, 0), b=0.004)
    for s in (1, -1):
        m.boite(0.010, 0.065, 0.065, PIERRERIE, at=(0.020, s * 0.20, -0.135), rot=(45, 0, 0), b=0)
        m.boite(0.008, 0.50, 0.022, LAITON, at=(0.019, s * 0.63, -0.146), b=0, pied=True)


def lamelle(m, pts, p, sens=1, **pose):
    """Un triangle sans épaisseur, vu d'un seul côté : les petits débris, trop minces pour qu'on voie leur tranche."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(q) for q in (pts if sens > 0 else pts[::-1])])
    m.ajoute(bm, p, ouvert=True, **pose)


def eclat(m, pts, p=ECLAT, x=-0.004, epais=False):
    """Un éclat debout, dans le plan de la vitre. `epais` : une grande lame, avec sa tranche."""
    a, b, c = pts
    if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0:
        pts = [a, c, b]
    if epais:
        m.plaque(pts, 0.008, p, at=(x, 0, 0), rot=(90, 0, 90), b=0)
    else:
        for dx, sens in ((0.006, 1), (-0.002, -1)):
            lamelle(m, [(x + dx, y, z) for y, z in pts], p, sens)


def angles(m, y0, y1, z0, z1, graine):
    """Les grands pans restés dans les coins : bord brisé en dents de scie, deux tailles par baie."""
    r = random.Random(graine + 100)
    for k, (cy, cz, sy, sz) in enumerate(((y0, z0, 1, 1), (y1, z0, -1, 1), (y1, z1, -1, -1), (y0, z1, 1, -1))):
        a, b = r.uniform(0.34, 0.72), r.uniform(0.30, 0.80)
        if (k + graine) % 4 == 1:
            a, b = a * 0.45, b * 0.45
        coin, long_y, long_z = (cy, cz), (cy + sy * a, cz), (cy, cz + sz * b)
        creux = (cy + sy * a * r.uniform(0.16, 0.30), cz + sz * b * r.uniform(0.18, 0.32))
        pointe = (cy + sy * a * r.uniform(0.40, 0.58), cz + sz * b * r.uniform(0.30, 0.46))
        for i, pts in enumerate(((coin, long_y, creux), (long_y, pointe, creux), (coin, creux, long_z))):
            eclat(m, list(pts), ECLAT_SOMBRE if i == 1 else ECLAT)


def feuillures(m, y0, y1, z0, z1, graine, grands):
    """Des crocs tout autour d'une baie, inégaux : quelques grandes lames, beaucoup de dents."""
    r = random.Random(graine)
    n = 0
    for bord, long_ in (("b", y1 - y0), ("h", y1 - y0), ("g", z1 - z0), ("d", z1 - z0)):
        t = 0.02
        while t < long_ - 0.08:
            w = r.uniform(0.08, 0.30)
            h = r.uniform(0.03, 0.13)
            if n in grands:
                h = r.uniform(0.38, 0.62)
                w = r.uniform(0.24, 0.34)
            w = min(w, long_ - t)
            d = r.uniform(-0.6, 1.4) * w
            if bord in "bh":
                z, s = (z0, 1) if bord == "b" else (z1, -1)
                pts = [(y0 + t, z), (y0 + t + w, z), (min(y1, max(y0, y0 + t + d)), z + s * h)]
            else:
                y, s = (y0, 1) if bord == "g" else (y1, -1)
                pts = [(y, z0 + t), (y + s * h * 0.8, min(z1, max(z0, z0 + t + d))), (y, z0 + t + w)]
            eclat(m, pts, ECLAT if n % 3 else ECLAT_SOMBRE, epais=n in grands)
            t += w + r.uniform(0.06, 0.34)
            n += 1


def verre_a_terre(m):
    r = random.Random(11)
    for i in range(58):
        devant = i < 46
        x = r.uniform(0.21, 1.15) if devant else r.uniform(-0.75, -0.21)
        y = r.gauss(0, 1.05)
        y = max(-2.6, min(2.6, y))
        t = r.uniform(0.04, 0.11) * (1.9 if i % 9 == 0 else 1.0)
        a = r.uniform(0, 360)
        lamelle(m, [(t, 0, 0), (-t * r.uniform(0.3, 0.8), t * r.uniform(0.3, 0.6), 0), (-t * r.uniform(0.2, 0.5), -t * r.uniform(0.3, 0.7), 0)], ECLAT if i % 3 else ECLAT_SOMBRE, at=(x, y, SOL + 0.004 + 0.001 * (i % 4)), rot=(0, 0, a))
    for i in range(9):
        t = r.uniform(0.035, 0.07)
        lamelle(m, [(t, 0, 0), (-t * 0.6, t * 0.5, 0), (-t * 0.3, -t * 0.6, 0)], ECLAT, at=(r.uniform(-0.11, 0.13), r.uniform(-2.4, 2.4), APPUI + 0.004), rot=(0, 0, r.uniform(0, 360)))


def noeuds():
    out = {n: Modele(ombre=0.15, sol=False) for n in ("fermee", "ouverte", "cassee")}

    for nom, glisse in (("fermee", False), ("ouverte", True)):
        m = out[nom]
        soubassement(m)
        bati(m)
        for y in (-M, M):
            meneau(m, y)
        for y0, y1 in ((-L + 0.10, -M - 0.027), (-M + 0.027, M - 0.027), (M + 0.027, L - 0.10)):
            traverse(m, y0, y1)
        chassis(m, -2 * M if glisse else 0.0, 0.055 if glisse else 0.012)
        with m.pose((0.19, 0, 1.97)):
            enseigne(m)
        for s in (1, -1):
            chaine(m, s * 0.90, 2.02, 1.96)

    c = out["cassee"]
    soubassement(c)
    bati(c)
    # Le meneau de gauche a cédé au milieu : il n'en reste qu'un moignon, et le haut pend de travers.
    meneau(c, -M, APPUI, 0.34)
    with c.pose((0.02, -M, HAUT - 0.11), (-21, 7, 0)):
        meneau(c, 0, -0.95, 0.0)
    # Celui de droite est resté, tordu vers la rue.
    with c.pose((0, M, APPUI), (0, 8, 0)):
        meneau(c, 0, 0, 0.82)
    with c.pose((0, M, HAUT - 0.11), (6, -5, 0)):
        meneau(c, 0, -1.05, 0)
    traverse(c, M + 0.03, L - 0.10)
    with c.pose((0, -L + 0.10, IMPOSTE), (-13, 0, 0)):
        c.boite(0.060, 1.05, 0.040, BOIS, at=(0, 0.525, 0), b=0.008, pied=True)
    # Le châssis est tombé dehors : le pied dans les débris, la tête contre l'appui.
    with c.pose((0.66, 0.22, SOL + 0.09), (7, -44, 6)):
        for z in (0.0, 0.70):
            c.boite(0.050, 1.40, 0.085, LAITON, at=(0, 0, z - 0.02), b=0.006, pied=True)
        for y in (-0.66, 0.66):
            c.boite(0.048, 0.085, 0.70, LAITON, at=(0, y, 0.02), b=0.006, pied=True)
        c.boite(0.026, 0.028, 0.24, ACIER, at=(0.03, 0.56, 0.26), b=0.008, pied=True)
        for pts in (((0, -0.63, 0.05), (0, -0.24, 0.05), (0, -0.63, 0.44)), ((0, 0.63, 0.70), (0, 0.30, 0.70), (0, 0.63, 0.38))):
            lamelle(c, list(pts), ECLAT, 1)
            lamelle(c, [(x - 0.004, y, z) for x, y, z in pts], ECLAT_SOMBRE, -1)
    for y0, y1, g in ((-L + 0.10, -M - 0.03, 3), (M + 0.03, L - 0.10, 8), (-M + 0.03, M - 0.03, 5)):
        angles(c, y0, y1, APPUI + 0.035, HAUT - 0.11, g)
    feuillures(c, -L + 0.10, -M - 0.03, APPUI + 0.035, HAUT - 0.11, 3, {2, 9, 27})
    feuillures(c, M + 0.03, L - 0.10, APPUI + 0.035, HAUT - 0.11, 8, {5, 17, 33})
    feuillures(c, -M + 0.03, M - 0.03, APPUI + 0.035, HAUT - 0.11, 5, {13})
    # L'enseigne ne tient plus que par la chaîne de gauche.
    a = 23
    with c.pose((0.20, -0.90, 1.97), (-a, 0, 0)):
        with c.pose((0, 0.90, 0)):
            enseigne(c)
    chaine(c, -0.90, 2.02, 1.96)
    chaine(c, 0.90, 2.02, 1.74)
    verre_a_terre(c)
    return out
