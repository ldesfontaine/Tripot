"""Lampe de bureau articulée : ressorts, rotules de laiton, ampoule allumée."""

import math

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.25
TRIANGLES = {"": 5000, "_bas": 1300}


def ressort(m, a, b, r, tours):
    """Ressort tendu entre deux points du plan x-z."""
    (x0, y, z0), (x1, _, z1) = a, b
    l = math.hypot(x1 - x0, z1 - z0)
    ux, uz = (x1 - x0) / l, (z1 - z0) / l
    pts = []
    n = tours * 7
    for i in range(n + 1):
        t, c = i / n, math.tau * tours * i / n
        d = r * math.cos(c)
        pts.append((x0 + ux * l * t - uz * d, y + r * math.sin(c), z0 + uz * l * t + ux * d))
    m.tube(pts, 0.0038, LAITON, rond=4, brut=True)


def figure(m):
    with m.pose((-0.045, 0, 0), (0, 0, 24)):
        m.tour([(0, 0.048), (0.108, 0.048), (0.110, 0.064, 0.008), (0.070, 0.084, 0.012), (0, 0.090)], OMBRE, seg=28, lisse=45, ouvert=True)
        m.cyl(0.018, 0.026, LAITON, at=(0, 0, 0.084), seg=14, b=0.004)
        # Deux bras doubles : pied, coude, tête.
        pied, coude, tete = (0.0, 0.118), (-0.082, 0.312), (0.050, 0.486)
        for s in (1, -1):
            for (x0, z0), (x1, z1) in ((pied, coude), (coude, tete)):
                m.tube([(x0, 0.015 * s, z0), (x1, 0.015 * s, z1)], 0.0075, LAITON, pas=1, rond=7)
        for x, z, r in ((*pied, 0.022), (*coude, 0.026), (*tete, 0.022)):
            m.cyl(r, 0.050, OMBRE, at=(x, -0.025, z), rot=(-90, 0, 0), seg=14, b=0.004)
            m.cyl(r * 0.45, 0.060, IVOIRE, at=(x, -0.030, z), rot=(-90, 0, 0), seg=10, b=0.002)
        if m.fin:
            ressort(m, (-0.010, 0, 0.142), (-0.062, 0, 0.262), 0.0095, 8)
            ressort(m, (-0.062, 0, 0.340), (0.012, 0, 0.436), 0.0095, 7)
        # Abat-jour : tôle épaisse, intérieur clair, ampoule.
        with m.pose((0.062, 0, 0.494), (0, 122, 0)):
            n = 28 if m.fin else 16
            m.tour([(0, -0.052), (0.026, -0.052, 0.006), (0.034, -0.020), (0.044, 0.004, 0.01), (0.092, 0.060, 0.02), (0.112, 0.130), (0.117, 0.133), (0.112, 0.136), (0.106, 0.130)], JOUEUR, seg=n, lisse=50, ouvert=True)
            m.tour([(0.107, 0.131), (0.086, 0.064), (0.038, 0.012), (0, 0.010)], Peinture(0xFFE7B8, lueur=0.7, usure=0), seg=n, lisse=60, ouvert=True)
            m.boule(0.036, Peinture(0xFFF2CC, lueur=2.4, usure=0), at=(0, 0, 0.072), ech=(1, 1, 1.15), seg=14)
            m.cyl(0.018, 0.034, LAITON, at=(0, 0, 0.012), seg=10, b=0)
            m.cyl(0.010, 0.020, NOIR, at=(0, 0, -0.070), seg=8, b=0.003)
    # Fil et interrupteur.
    m.tube([(-0.140, -0.050, 0.062), (-0.165, -0.020, 0.054), (-0.150, 0.040, 0.054), (-0.172, 0.075, 0.052)], 0.0055, NOIR, pas=9, rond=5)
    m.boule(0.012, Peinture(0xC8452A, usure=0), at=(0.035, 0.030, 0.086), ech=(1, 1, 0.6), seg=10)


def noeuds():
    return pion("lampe", figure)
