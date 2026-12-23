"""
Passe-plat à volet roulant : passage de 1,40 m de large, de 1,00 à 2,00 m (le code du casino), mur de 0,30 m.
Origine : au bas du passage (à 1,00 m du sol), au milieu, comme le jeu pose ses
passages. `ferme` (lames baissées), `ouvert` (volet enroulé dans son coffre), `casse` (lames
crevées et pendantes, débris sur la tablette et au sol : ce qu'on trouve après un saut au travers).

Les lames et le coffre sont teintés : la couleur d'instance du jeu donne celle du lieu.
"""

import math

from tripot.couleurs import ACIER, ACIER_SOMBRE, BOIS, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
LAMES = Peinture(0xD9D4CA, teinte=1.0, usure=0.35)
CADRE = Peinture(0x3B3F45, usure=0.45)
L, Z0, Z1 = 0.70, 1.00, 2.00
TABLE = 1.05  # dessus de la tablette
COFFRE = 1.82  # dessous du coffre
P = (COFFRE - TABLE - 0.05) / 9  # pas des lames


def cadre(m):
    m.boite(0.30, 2 * L, TABLE - Z0, BOIS, at=(0, 0, Z0), b=0.012, pied=True)
    for s in (1, -1):
        m.boite(0.11, 0.055, COFFRE - TABLE, CADRE, at=(0, s * (L - 0.0275), TABLE), b=0.008, pied=True)
    m.boite(0.22, 2 * L, Z1 - COFFRE, LAMES, at=(0, 0, COFFRE), b=0.025, pied=True)
    for s in (1, -1):
        m.boite(0.232, 0.05, Z1 - COFFRE - 0.012, CADRE, at=(0, s * (L - 0.04), COFFRE + 0.006), b=0.006, pied=True)


def lame(m, z, y=0.0, l=2 * L - 0.11, rot=(0, 0, 0), x=0.0):
    with m.pose((x, y, z), rot):
        m.boite(0.020, l, P - 0.008, LAMES, b=0.006)
        m.boite(0.012, l, 0.012, ACIER_SOMBRE, at=(0, 0, -P / 2), b=0)


def barre(m, z, y=0.0, l=2 * L - 0.11, rot=(0, 0, 0), x=0.0):
    with m.pose((x, y, z), rot):
        m.boite(0.038, l, 0.055, ACIER, b=0.010)
        for k in (1, -1):
            m.boite(0.020, 0.22, 0.022, LAITON, at=(k * 0.026, 0, 0), b=0.004)


def moignon(m, s, z, dy, dz, x=-0.015):
    """Bout de lame resté dans la coulisse de droite ou de gauche (s), qui file de (dy, dz) vers le milieu."""
    l = math.hypot(dy, dz)
    lame(m, z + dz / 2, y=s * (L - 0.055 - dy / 2), l=l, rot=(-s * math.degrees(math.atan2(dz, dy)), 0, 0), x=x)


def noeuds():
    out = {n: Modele(ombre=0.2, sol=False) for n in ("ferme", "ouvert", "casse")}
    f = out["ferme"]
    cadre(f)
    barre(f, TABLE + 0.028)
    for i in range(8):
        lame(f, TABLE + 0.05 + P * (i + 0.5))
    lame(f, COFFRE - P / 2 + 0.004)

    o = out["ouvert"]
    cadre(o)
    lame(o, COFFRE - 0.035)
    barre(o, COFFRE - 0.10)

    c = out["casse"]
    cadre(c)
    # En haut, deux lames tiennent encore ; la troisième est crevée, ses deux moitiés tombent vers le trou.
    lame(c, COFFRE - 0.04)
    lame(c, COFFRE - 0.125)
    moignon(c, 1, COFFRE - 0.21, 0.56, -0.20)
    moignon(c, -1, COFFRE - 0.21, 0.48, -0.27)
    # Les bouts restés dans les coulisses, de longueurs inégales.
    for s, z, dy, dz in ((1, 1.42, 0.28, -0.09), (1, 1.30, 0.13, 0.02), (1, 1.18, 0.36, -0.05), (-1, 1.45, 0.16, -0.10), (-1, 1.27, 0.25, 0.06), (-1, 1.13, 0.42, -0.03)):
        moignon(c, s, z, dy, dz)
    # La barre du bas tient encore à gauche et a plongé jusqu'à la tablette.
    a, b = (L - 0.05, 1.56), (-0.40, TABLE + 0.035)
    barre(c, (a[1] + b[1]) / 2, y=(a[0] + b[0]) / 2, l=math.hypot(a[0] - b[0], a[1] - b[1]), rot=(math.degrees(math.atan2(a[1] - b[1], a[0] - b[0])), 0, 0), x=-0.07)
    # Débris : sur la tablette, puis au sol du côté de la sortie (-x).
    lame(c, TABLE + 0.018, y=-0.18, l=0.42, rot=(0, 90, 22), x=0.04)
    for x, y, z, l, a in ((-0.36, 0.25, 0.012, 0.55, 35), (-0.55, -0.22, 0.012, 0.34, -60), (-0.30, -0.45, 0.012, 0.22, 10)):
        lame(c, z, y=y, l=l, rot=(0, 90, a), x=x)
    # Origine au bas du passage.
    for m in out.values():
        for q in m.pieces:
            q.v[:, 2] -= Z0
    return out
