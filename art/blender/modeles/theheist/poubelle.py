"""Poubelle de rue : fût cannelé, cerclages, couvercle bombé à volet."""

import math

from tripot.couleurs import ACIER_SOMBRE, FONTE, JAUNE
from tripot.forme import Peinture

TAILLE = (0.60, 0.60, 0.95)
TRIANGLES = 900


def construire(m):
    tole = Peinture(0x5E7A6B, usure=0.4)
    m.tour([(0, 0), (0.235, 0, 0.02), (0.272, 0.70), (0.272, 0.74), (0, 0.74)], tole, seg=16)
    for i in range(8):
        a = math.tau * i / 8
        m.boite(0.012, 0.050, 0.50, tole, at=(0.257 * math.cos(a), 0.257 * math.sin(a), 0.39), rot=(0, 3, math.degrees(a)), b=0)
    m.cyl(0.254, 0.035, FONTE, at=(0, 0, 0.055), seg=16, b=0.008)
    m.tour([(0, 0.725), (0.300, 0.725), (0.300, 0.785, 0.022), (0.225, 0.878), (0.12, 0.918), (0, 0.930)], ACIER_SOMBRE, seg=24, lisse=70)
    m.boite(0.020, 0.245, 0.085, FONTE, at=(0.262, 0, 0.822), rot=(0, -37, 0), b=0.006)
    m.boite(0.012, 0.130, 0.130, JAUNE, at=(0.262, 0, 0.42), rot=(0, 3, 0), b=0.004)
    m.tore(0.045, 0.009, FONTE, at=(0, 0, 0.905), rot=(90, 0, 0), arc=(0, 180), seg=12, rond=5)
