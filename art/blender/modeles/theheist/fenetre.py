"""
Fenêtre à deux battants : ouverture de 1,20 × 1,20 m, appui à 0,90 m, mur de 0,30 m. Origine : au sol, au milieu de
l'ouverture ; l'avant (+x) est le côté vers lequel les battants s'ouvrent. Nœuds `fermee`, `ouverte` (battants rabattus
dehors), `cassee` (carreaux en éclats dans le cadre, un battant qui pend, verre au sol).

La menuiserie est teintée : la couleur d'instance du jeu donne celle du lieu (sans elle, peinture blanc cassé).
"""

from tripot.couleurs import ACIER, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BOIS = Peinture(0xD9D4CA, teinte=1.0, usure=0.25)
PIERRE = Peinture(0xB9AD99, usure=0.3)
VITRE = Peinture(0x2B4254, brille=0.9, usure=0)
REFLET = Peinture(0x6F93A8, brille=1.0, usure=0)
ECLAT = Peinture(0x9CC4D4, brille=1.0, usure=0)

Z0, Z1 = 0.90, 2.10  # ouverture
ZA = 0.96  # dessus de l'appui
MO = 0.60  # demi-largeur
D = 0.07  # montant du dormant
BL = MO - D - 0.003  # largeur d'un battant
BH = Z1 - D - ZA - 0.006  # hauteur d'un battant
T = 0.055  # montant d'un battant


def dormant(m):
    # Appui de pierre, avec son nez et sa goutte.
    m.boite(0.30, 2 * MO, 0.045, PIERRE, at=(0, 0, Z0 + 0.015), b=0.008, pied=True)
    m.boite(0.26, 2 * MO, 0.018, PIERRE, at=(0, 0, Z0), b=0, pied=True)
    for s in (1, -1):
        m.boite(0.10, D, Z1 - ZA, BOIS, at=(0, s * (MO - D / 2), ZA), b=0.008, pied=True)
        for z in (ZA + 0.16, Z1 - D - 0.16):
            m.cyl(0.014, 0.10, ACIER, at=(0.045, s * (MO - D), z - 0.05), seg=8, b=0)
    m.boite(0.10, 2 * (MO - D), D, BOIS, at=(0, 0, Z1 - D), b=0.008, pied=True)


def carreau(m, y0, y1, z0, z1):
    m.boite(0.010, y1 - y0, z1 - z0, VITRE, at=(0, (y0 + y1) / 2, z0), b=0, pied=True)
    for dz, l in ((0.0, 0.20), (-0.07, 0.11)):
        for x in (0.0062, -0.0062):
            m.boite(0.002, 0.016, l, REFLET, at=(x, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2 + dz + 0.03), rot=(-38, 0, 0), b=0)


def battant(m, s, verre=True, traverse=True, poignee=True):
    """Gond à l'origine (bas du battant), le battant va vers -s · y."""
    y = lambda d: -s * d
    for d in (T / 2, BL - T / 2):
        m.boite(0.045, T, BH, BOIS, at=(0, y(d), 0), b=0.007, pied=True)
    for z in (0, BH - T):
        m.boite(0.043, BL - 2 * T, T, BOIS, at=(0, y(BL / 2), z), b=0.006, pied=True)
    if traverse:
        m.boite(0.036, BL - 2 * T, 0.030, BOIS, at=(0, y(BL / 2), BH / 2 - 0.015), b=0.004, pied=True)
    if verre:
        ya, yb = sorted((y(T - 0.006), y(BL - T + 0.006)))
        carreau(m, ya, yb, T - 0.006, BH / 2 - 0.012)
        carreau(m, ya, yb, BH / 2 + 0.012, BH - T + 0.006)
    if poignee:
        for x in (0.030, -0.030):
            m.boite(0.016, 0.028, 0.07, LAITON, at=(x, y(BL - T / 2), BH * 0.45), b=0.004)
            m.boite(0.018, 0.018, 0.10, LAITON, at=(x * 1.5, y(BL - T / 2), BH * 0.40), b=0.004)


def pose_battant(m, s, angle, penche=0.0, chute=0.0):
    """`angle` : ouverture vers l'avant, en degrés."""
    return m.pose((0.022 if angle else 0, s * (MO - D), ZA + 0.003 - chute), (penche, 0, s * angle))


def dents(m, s, liste, y0, y1, z0, z1):
    """Éclats restés dans la feuillure : (bord, position le long du bord, largeur, longueur, dévers)."""
    for bord, t, l, h, d in liste:
        if bord in "bh":
            y, z, sens = y0 + (y1 - y0) * t, z0 if bord == "b" else z1, 1 if bord == "b" else -1
            pts = [(y - l / 2, z), (y + l / 2, z), (y + d, z + sens * h)]
        else:
            y, z, sens = y0 if bord == "g" else y1, z0 + (z1 - z0) * t, 1 if bord == "g" else -1
            pts = [(y, z - l / 2), (y + sens * h, z + d), (y, z + l / 2)]
        a, b, c = pts
        if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0:
            pts = [a, c, b]
        m.plaque(pts, 0.008, ECLAT, at=(-0.004, 0, 0), rot=(90, 0, 90), b=0)


def noeuds():
    f = Modele(ombre=0.2, sol=False)
    dormant(f)
    for s in (1, -1):
        with pose_battant(f, s, 0):
            battant(f, s, poignee=s > 0)

    o = Modele(ombre=0.2, sol=False)
    dormant(o)
    for s, a in ((1, 108), (-1, 138)):
        with pose_battant(o, s, a):
            battant(o, s, poignee=s > 0)

    c = Modele(ombre=0.2)
    dormant(c)
    # Le battant de droite reste fermé : il ne garde que des crocs de verre, et sa traverse a cédé.
    with pose_battant(c, -1, 0):
        battant(c, -1, verre=False, traverse=False, poignee=False)
        y0, y1 = T - 0.004, BL - T + 0.004
        dents(c, -1, (("b", 0.14, 0.13, 0.30, 0.03), ("b", 0.48, 0.20, 0.13, -0.05), ("b", 0.86, 0.14, 0.41, -0.05),
                      ("h", 0.20, 0.17, 0.36, 0.05), ("h", 0.62, 0.20, 0.16, -0.03), ("h", 0.90, 0.09, 0.24, -0.02),
                      ("g", 0.30, 0.20, 0.16, 0.04), ("g", 0.62, 0.22, 0.09, -0.05), ("d", 0.72, 0.24, 0.19, -0.07), ("d", 0.36, 0.14, 0.08, 0.02)),
              y0, y1, T - 0.004, BH - T + 0.004)
        c.boite(0.030, 0.24, 0.028, BOIS, at=(0.004, BL - T - 0.10, BH / 2 - 0.07), rot=(32, 0, 0), b=0.004)
    # Celui de gauche, arraché de son gond du haut, pend vers l'extérieur.
    with pose_battant(c, 1, 62, penche=17, chute=0.05):
        battant(c, 1, verre=False, traverse=False)
        dents(c, 1, (("b", 0.3, 0.2, 0.19, 0.04), ("b", 0.8, 0.12, 0.09, 0), ("h", 0.7, 0.18, 0.22, -0.04), ("g", 0.5, 0.2, 0.11, 0.03)),
              -BL + T - 0.004, -T + 0.004, T - 0.004, BH - T + 0.004)
    # Verre sur l'appui et au sol, devant.
    for x, y, z, r, a in ((0.11, -0.20, ZA, 0.075, 20), (0.09, -0.38, ZA, 0.05, 140), (0.12, 0.10, ZA, 0.045, 260),
                          (0.30, -0.15, 0, 0.13, 70), (0.42, -0.34, 0, 0.09, 190), (0.34, 0.08, 0, 0.07, 310), (0.55, -0.08, 0, 0.055, 15), (0.24, -0.46, 0, 0.06, 100)):
        c.plaque([(r, 0), (-r * 0.5, r * 0.45), (-r * 0.3, -r * 0.55)], 0.006, ECLAT, at=(x, y, z), rot=(0, 0, a), b=0)
    return {"fermee": f, "ouverte": o, "cassee": c}
