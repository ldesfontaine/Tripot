"""
Trappe de plancher, 1,20 × 1,20 × 0,08 m, à plat (les trous des plans font 1,20). Origine : au sol, au milieu. `fermee` (tôle larmée, anneau),
`ouverte` (le capot debout sur ses charnières, à l'arrière, retenu par sa béquille ; le trou et son échelle).
"""

import math

from tripot.couleurs import ACIER, ACIER_SOMBRE, FONTE, JAUNE
from tripot.forme import Modele, Peinture

TRIANGLES = 900
TOLE = Peinture(0x767D84, brille=0.45, usure=0.5)
CADRE = Peinture(0x4A4F55, brille=0.3, usure=0.55)
TROU = Peinture(0x08090A, usure=0)
B = 0.075
L = 1.20
D = L / 2 - B / 2  # axe du cadre


def cadre(m):
    for x in (D, -D):
        m.boite(B, L, 0.045, CADRE, at=(x, 0, 0), b=0.008, pied=True)
    for y in (D, -D):
        m.boite(L - 2 * B, B, 0.045, CADRE, at=(0, y, 0), b=0.008, pied=True)
    # Bande de signalisation à l'avant.
    for k in range(-4, 5):
        m.boite(0.045, 0.06, 0.004, JAUNE, at=(D, k * 0.12, 0.044), rot=(0, 0, 28), b=0, pied=True)


def capot(m):
    """Charnière à l'origine, le capot s'étend vers +x, son dessous à z = 0."""
    c = L - 2 * B - 0.008
    m.boite(c, c, 0.028, TOLE, at=(c / 2, 0, 0), b=0.006, pied=True)
    # Raidisseurs du dessous : on les voit quand le capot est debout.
    for y in (-0.30, 0.30):
        m.boite(c - 0.12, 0.05, 0.014, CADRE, at=(c / 2, y, -0.012), b=0, pied=True)
    # Larmes en épi.
    for i in range(4):
        for j in range(4):
            m.boite(0.12, 0.028, 0.008, ACIER, at=(c * (i + 0.5) / 4, c * ((j + 0.5) / 4 - 0.5), 0.028), rot=(0, 0, 45 if (i + j) % 2 else -45), b=0)
    # Anneau dans sa cuvette.
    m.cyl(0.075, 0.008, FONTE, at=(c - 0.14, 0, 0.028), seg=12, b=0)
    m.tore(0.052, 0.012, ACIER, at=(c - 0.14, 0, 0.046), seg=10, rond=4)
    for y in (-0.33, 0.33):
        m.cyl(0.022, 0.17, ACIER_SOMBRE, at=(0, y - 0.085, 0.024), rot=(-90, 0, 0), seg=8, b=0)


def noeuds():
    f = Modele(ombre=0.12)
    cadre(f)
    with f.pose((-(L / 2 - B - 0.004), 0, 0.022)):
        capot(f)

    o = Modele(ombre=0.2)
    cadre(o)
    o.boite(L - 2 * B, L - 2 * B, 0.006, TROU, at=(0, 0, 0), b=0, pied=True, sans="z-")
    # Les têtes de l'échelle qui descend, côté avant.
    for y in (-0.20, 0.20):
        o.tube([(0.26, y, 0.01), (0.26, y, 0.30), (0.32, y, 0.36), (0.40, y, 0.30), (0.40, y, 0.04)], 0.022, ACIER, pas=6, rond=4)
    for x in (0.12, -0.04):
        o.boite(0.03, 0.44, 0.012, ACIER_SOMBRE, at=(x, 0, 0.006), b=0, pied=True)
    with o.pose((-(L / 2 - B - 0.004), 0, 0.05), (0, -100, 0)):
        capot(o)
    # La béquille.
    a, b = (-0.14, 0.48, 0.045), (-(L / 2 - B - 0.004) - 0.07, 0.48, 0.52)
    o.tube([a, b], 0.012, ACIER, rond=5, brut=True)
    return {"fermee": f, "ouverte": o}
