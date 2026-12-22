"""Tasse de café fumante, sur sa soucoupe, un sucre à côté."""

import math

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, LAITON, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.25
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    n = 32 if m.fin else 18
    m.tour([(0, 0.046), (0.090, 0.050), (0.158, 0.068, 0.006), (0.160, 0.074), (0.150, 0.075), (0.088, 0.062), (0, 0.060)], IVOIRE, seg=n)
    with m.pose((-0.012, 0, 0)):
        # Paroi épaisse : on voit la lèvre et l'intérieur.
        m.tour([(0, 0.062), (0.070, 0.062, 0.006), (0.075, 0.080), (0.118, 0.110, 0.035), (0.140, 0.210), (0.143, 0.306, 0.005), (0.133, 0.306, 0.005), (0.128, 0.270), (0.124, 0.262)], JOUEUR, seg=n, lisse=60, ouvert=True)
        m.tour([(0.1395, 0.226), (0.1432, 0.262)], IVOIRE, seg=n, ouvert=True)
        m.tour([(0.1290, 0.280), (0.100, 0.282), (0.05, 0.282), (0, 0.282)], Peinture(0x5A3220, usure=0), seg=n, ouvert=True)
        m.tour([(0.1285, 0.2825), (0.112, 0.2835)], Peinture(0xC08A55, usure=0), seg=n, ouvert=True)
        # Anse.
        m.tube([(0.0, 0.136, 0.272), (0.0, 0.205, 0.268), (0.0, 0.214, 0.200), (0.0, 0.165, 0.150), (0.0, 0.122, 0.142)], lambda t: 0.0165 + 0.004 * abs(2 * t - 1), JOUEUR, pas=12, rond=9)
        # Trois volutes de vapeur.
        for i, (x, y, h, p) in enumerate(((0.030, 0.034, 0.215, IVOIRE), (-0.045, -0.004, 0.262, Peinture(0xF3E4EC, usure=0)), (0.020, -0.052, 0.190, IVOIRE))):
            s = 1 if i % 2 else -1
            m.tube([(x, y, 0.300), (x, y + 0.032 * s, 0.300 + h * 0.30), (x, y - 0.024 * s, 0.300 + h * 0.62), (x, y + 0.020 * s, 0.300 + h)], lambda t: 0.0175 * math.sin(math.pi * (0.12 + 0.86 * t)) + 0.002, p, pas=18, rond=7)
    # Petite cuillère et sucre sur la soucoupe.
    if m.fin:
        m.tube([(0.118, -0.095, 0.082), (0.135, -0.010, 0.080), (0.128, 0.060, 0.082)], 0.0055, LAITON, pas=6, rond=6)
        m.boule(0.019, LAITON, at=(0.114, 0.082, 0.080), rot=(0, 0, 105), ech=(1.35, 0.85, 0.35), seg=12)
    m.boite(0.030, 0.030, 0.026, Peinture(0xFFFDF8, usure=0.1), at=(0.106, -0.112, 0.086), rot=(0, 0, 22), b=0.004)


def noeuds():
    return pion("tasse", figure)
