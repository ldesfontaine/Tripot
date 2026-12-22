"""
Vitrine de la bijouterie : passage de 5,50 m, de 0,50 à 2,60 m, mur de 0,30. Origine : au bas du passage (à 0,50 m du
sol), au milieu, comme le jeu pose ses passages ; le soubassement descend jusqu'au sol. La rue est à l'avant (+x).
`fermee` (trois baies, châssis au milieu, enseigne), `ouverte` (vantaux repliés en accordéon aux deux bouts), `cassee`
(verre au sol, châssis et meneaux à terre, enseigne penchée).

L'image dit la règle : ouverte ou cassée, rien ne reste au-dessus de l'appui sur les 5,50 m, jusqu'à 2,25 m du sol.
Les piédroits et les vantaux repliés sont hors du passage, devant le mur.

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
TETE = 1.75  # au-dessus (2,25 m du sol), on est sorti du passage


def soubassement(m):
    m.boite(0.34, 2 * L, 0.08, PIERRE, at=(0, 0, SOL), b=0.008, pied=True)
    m.boite(0.31, 2 * L, 0.42, BOIS, at=(0, 0, SOL + 0.075), b=0, pied=True)
    for x in (0.160, -0.160):
        for k in range(4):
            y = -L + 2 * L * (k + 0.5) / 4
            m.boite(0.016, 1.10, 0.27, PANNEAU, at=(x, y, SOL + 0.15), b=0.006 if x > 0 else 0, pied=True)
            m.boite(0.008, 0.90, 0.018, LAITON, at=(x * 1.052, y, SOL + 0.275), b=0, pied=True)
    # Le dessus affleure l'appui du jeu (0,50 m), à 5 mm près pour ne pas scintiller.
    m.boite(0.37, 2 * L, 0.055, BOIS, at=(0, 0, -0.050), b=0.014, pied=True)


def bati(m):
    """Piédroits à côté du passage, sur la face du mur, et linteau au-dessus des têtes."""
    for s in (1, -1):
        # La face côté passage est celle du tableau du mur : la dessiner deux fois scintillerait.
        dedans = "y-" if s > 0 else "y+"
        m.boite(0.33, 0.10, HAUT, BOIS, at=(0, s * (L + 0.05), 0), b=0.014, pied=True, sans=dedans)
        m.boite(0.36, 0.12, 0.14, BOIS, at=(0, s * (L + 0.06), 0), b=0.012, pied=True, sans=dedans)
    m.boite(0.17, 2 * L, 0.11, BOIS, at=(0, 0, HAUT - 0.11), b=0.012, pied=True)


def accordeon(m):
    """Six vantaux étroits repliés à chaque bout, à côté du passage et devant le mur."""
    z0, h = 0.03, HAUT - 0.20
    for s in (1, -1):
        for i in range(6):
            y = s * (L + 0.030 + i * 0.045)
            with m.pose((0.275, y, z0), (0, 0, (-1) ** i * s * 7)):
                for x in (-0.100, 0.100):
                    m.boite(0.030, 0.022, h, LAITON, at=(x, 0, 0), b=0, pied=True)
                for z in (0, h - 0.04):
                    m.boite(0.170, 0.022, 0.040, LAITON, at=(0, 0, z), b=0, pied=True)
                if i == 5:
                    m.boite(0.028, 0.030, 0.24, ACIER, at=(0.06, s * 0.022, 0.72), b=0.006, pied=True)
        # Le rail qui les porte.
        m.boite(0.26, 0.29, 0.030, ACIER, at=(0.29, s * (L + 0.145), z0 + h), b=0.006, pied=True)


def meneau(m, y, z0=APPUI, z1=HAUT - 0.10):
    m.boite(0.085, 0.055, z1 - z0, BOIS, at=(0, y, z0), b=0.010, pied=True)
    m.boite(0.094, 0.012, z1 - z0 - 0.02, LAITON, at=(0, y, z0 + 0.01), b=0, pied=True)


def traverse(m, y0, y1):
    m.boite(0.060, y1 - y0, 0.040, BOIS, at=(0, (y0 + y1) / 2, IMPOSTE), b=0.008, pied=True)


def chassis(m, y, x):
    """Le châssis du milieu : cadre de laiton et sa poignée."""
    l, z0, z1 = 2 * M - 0.075, APPUI + 0.04, IMPOSTE - 0.005
    for s in (1, -1):
        m.boite(0.030, 0.035, z1 - z0, LAITON, at=(x, y + s * (l / 2 - 0.018), z0), b=0.006, pied=True)
    for z in (z0, z1 - 0.035):
        m.boite(0.028, l - 0.07, 0.035, LAITON, at=(x, y, z), b=0.006, pied=True)
    for k in (1, -1):
        m.boite(0.026, 0.028, 0.24, ACIER, at=(x + k * 0.028, y + l / 2 - 0.09, 0.72), b=0.008, pied=True)


def enseigne(m):
    """Plaque au diamant ; repère en son milieu."""
    m.boite(0.030, 1.70, 0.20, ENSEIGNE, b=0.010)
    for z in (-0.076, 0.076):
        m.boite(0.010, 1.60, 0.012, LAITON, at=(0.017, 0, z), b=0)
    m.boite(0.014, 0.100, 0.100, PIERRERIE, at=(0.019, 0, 0), rot=(45, 0, 0), b=0.004)
    for s in (1, -1):
        m.boite(0.010, 0.048, 0.048, PIERRERIE, at=(0.017, s * 0.15, 0), rot=(45, 0, 0), b=0)
        m.boite(0.008, 0.42, 0.018, LAITON, at=(0.016, s * 0.50, 0), b=0)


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


def crocs(m, graine):
    """Ce qui reste du verre : une frange courte sous le linteau, deux pans étirés dans les coins hauts."""
    r = random.Random(graine)
    haut = HAUT - 0.11
    y = -L + 0.02
    n = 0
    while y < L - 0.10:
        w = min(r.uniform(0.08, 0.30), L - 0.02 - y)
        h = r.uniform(0.04, 0.13)
        eclat(m, [(y, haut), (y + w, haut), (y + r.uniform(0.0, 1.0) * w, haut - h)], ECLAT if n % 3 else ECLAT_SOMBRE, epais=n % 9 == 2)
        y += w + r.uniform(0.02, 0.16)
        n += 1
    for s in (1, -1):
        eclat(m, [(s * L, haut), (s * (L - 0.75), haut), (s * (L - 0.16), haut - 0.19)], epais=True)


def verre_a_terre(m):
    r = random.Random(11)
    for i in range(92):
        devant = i < 72
        x = r.uniform(0.21, 1.15) if devant else r.uniform(-0.75, -0.21)
        y = r.gauss(0, 1.05)
        y = max(-2.6, min(2.6, y))
        t = r.uniform(0.04, 0.11) * (1.9 if i % 9 == 0 else 1.0)
        a = r.uniform(0, 360)
        lamelle(m, [(t, 0, 0), (-t * r.uniform(0.3, 0.8), t * r.uniform(0.3, 0.6), 0), (-t * r.uniform(0.2, 0.5), -t * r.uniform(0.3, 0.7), 0)], ECLAT if i % 3 else ECLAT_SOMBRE, at=(x, y, SOL + 0.004 + 0.001 * (i % 4)), rot=(0, 0, a))
    for i in range(14):
        t = r.uniform(0.035, 0.07)
        lamelle(m, [(t, 0, 0), (-t * 0.6, t * 0.5, 0), (-t * 0.3, -t * 0.6, 0)], ECLAT, at=(r.uniform(-0.11, 0.13), r.uniform(-2.4, 2.4), 0.007), rot=(0, 0, r.uniform(0, 360)))


def noeuds():
    out = {n: Modele(ombre=0.15, sol=False) for n in ("fermee", "ouverte", "cassee")}
    for m in out.values():
        soubassement(m)
        bati(m)

    f = out["fermee"]
    f.boite(0.10, 2 * L, 0.030, LAITON, at=(0, 0, 0.004), b=0.008, pied=True)
    for y in (-M, M):
        meneau(f, y)
    for y0, y1 in ((-L, -M - 0.027), (-M + 0.027, M - 0.027), (M + 0.027, L)):
        traverse(f, y0, y1)
    chassis(f, 0.0, 0.012)

    o = out["ouverte"]
    accordeon(o)

    for m in (f, o):
        with m.pose((0.112, 0, 1.99)):
            enseigne(m)

    c = out["cassee"]
    crocs(c, 3)
    # L'enseigne a pris le choc : elle penche, sans descendre dans le passage.
    with c.pose((0.125, 0.06, 1.95), (5.5, 0, 0)):
        enseigne(c)
    # Le châssis et les deux meneaux sont à terre, sur le trottoir.
    with c.pose((0.95, 0.20, SOL), (0, 0, 14)):
        for x in (-0.55, 0.55):
            c.boite(0.085, 1.40, 0.045, LAITON, at=(x, 0, 0), b=0.008, pied=True)
        for y in (-0.66, 0.66):
            c.boite(1.02, 0.085, 0.043, LAITON, at=(0, y, 0), b=0.008, pied=True)
        c.boite(0.24, 0.035, 0.030, ACIER, at=(0.20, 0.57, 0.045), b=0.008, pied=True)
        for pts in (((-0.50, -0.62, 0.012), (-0.02, -0.62, 0.012), (-0.50, -0.20, 0.012)), ((0.50, 0.62, 0.012), (0.10, 0.62, 0.012), (0.50, 0.18, 0.012))):
            lamelle(c, list(pts), ECLAT)
    for x, y, a, l in ((0.62, -1.45, 62, 1.45), (-0.55, 1.10, -28, 0.95), (1.10, 1.65, 104, 0.70)):
        c.boite(l, 0.070, 0.055, BOIS, at=(x, y, SOL), rot=(0, 0, a), b=0.010, pied=True)
        c.boite(l - 0.06, 0.016, 0.008, LAITON, at=(x, y, SOL + 0.053), rot=(0, 0, a), b=0, pied=True)
    verre_a_terre(c)
    return out
