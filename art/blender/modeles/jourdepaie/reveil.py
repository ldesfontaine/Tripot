"""Réveil à deux cloches, cadran bombé, dix heures dix."""

import math

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.25
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    n = 36 if m.fin else 16
    with m.pose((0, 0, 0.268), (0, 90, 0)):
        # Axe z local = vers l'avant ; x local = vers le bas.
        m.tour([(0, -0.070), (0.120, -0.070, 0.020), (0.166, -0.030, 0.030), (0.166, 0.050, 0.012), (0, 0.050)], JOUEUR, seg=n, lisse=50)
        m.tour([(0.170, 0.044), (0.168, 0.064, 0.005), (0.152, 0.066, 0.005), (0.140, 0.050)], LAITON, seg=n, lisse=50, ouvert=True)
        with m.eclaire(0.3):
            m.tour([(0.146, 0.053), (0.10, 0.054), (0, 0.055)], IVOIRE, seg=n, ouvert=True)
        for h in range(12):
            a = math.tau * h / 12
            l = 0.024 if h % 3 == 0 else 0.013
            if m.fin or h % 3 == 0:
                r = 0.134 - l / 2
                m.boite(l, 0.009 if h % 3 == 0 else 0.005, 0.004, NOIR, at=(r * math.cos(a), r * math.sin(a), 0.055), rot=(0, 0, math.degrees(a)), b=0)
        # x local pointe vers le bas : l'aiguille des heures à dix, celle des minutes à deux.
        for a, l, e in ((180 - 55, 0.066, 0.014), (180 + 62, 0.096, 0.009)):
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            m.boite(l, e, 0.005, NOIR, at=(c * l * 0.42, s * l * 0.42, 0.062), rot=(0, 0, a), b=0)
        m.boite(0.050, 0.004, 0.003, Peinture(0xC8452A, usure=0), at=(0.018, -0.012, 0.0655), rot=(0, 0, -32), b=0)
        m.cyl(0.010, 0.010, LAITON, at=(0, 0, 0.060), seg=12, b=0.002)
        # Au dos : clé et molettes.
        if m.fin:
            m.cyl(0.020, 0.016, LAITON, at=(0.030, 0.040, -0.086), seg=12, b=0.003)
            m.cyl(0.020, 0.016, LAITON, at=(0.030, -0.040, -0.086), seg=12, b=0.003)
            m.boite(0.020, 0.052, 0.008, LAITON, at=(-0.035, 0, -0.082), b=0.003)
    for s in (1, -1):
        # Cloches penchées, leur tige, les pieds en boule.
        with m.pose((0, 0.104 * s, 0.418), (-33 * s, 0, 0)):
            m.tour([(0.072, 0), (0.074, 0.010), (0.062, 0.042, 0.02), (0.030, 0.064), (0, 0.068)], OMBRE, seg=20, lisse=60, ouvert=True)
            m.tour([(0, 0.004), (0.072, 0)], NOIR, seg=20, ouvert=True)
            m.tour([(0.0735, -0.002), (0.0765, 0.003), (0.0735, 0.009)], LAITON, seg=20, ouvert=True)
            m.cyl(0.008, 0.040, LAITON, at=(0, 0, -0.030), seg=8, b=0)
            m.boule(0.011, LAITON, at=(0, 0, 0.070), seg=10)
        m.tube([(0.0, 0.080 * s, 0.140), (0.0, 0.122 * s, 0.075)], lambda t: 0.017 - 0.004 * t, LAITON, pas=1, rond=9)
        m.boule(0.021, LAITON, at=(0, 0.126 * s, 0.068), seg=12)
    # Marteau entre les cloches, poignée au-dessus.
    m.tube([(0, 0, 0.425), (0, 0, 0.476)], 0.0065, LAITON, pas=1, rond=6)
    m.cyl(0.013, 0.050, NOIR, at=(0, -0.025, 0.480), rot=(-90, 0, 0), seg=10, b=0.003)
    m.tube([(0, 0.112, 0.480), (0, 0.090, 0.532), (0, 0, 0.552), (0, -0.090, 0.532), (0, -0.112, 0.480)], 0.0095, LAITON, pas=14, rond=7 if m.fin else 5)


def noeuds():
    return pion("reveil", figure)
