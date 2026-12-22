"""Dugong assis sur sa nageoire, ventre clair, museau large, l'air satisfait."""

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, NOIR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    # Assis : le ventre s'écrase un peu sur le socle.
    with m.pose((0, 0, -0.034), ech=(1, 1, 1.03)):
        peau = m.argile([
            ("e", (-0.005, 0, 0.225), (0.128, 0.138, 0.150)),
            ("e", (0.010, 0, 0.345), (0.104, 0.112, 0.110)),
            ("e", (0.026, 0, 0.470), (0.094, 0.090, 0.088)),
            ("c", (-0.060, 0, 0.140), (-0.150, 0, 0.092), 0.085, 0.040),
        ], JOUEUR, k=0.075, triangles=1300)
        # Nageoire de queue, posée derrière en croissant.
        m.argile([
            ("c", (-0.135, 0, 0.090), (-0.180, 0, 0.082), 0.040, 0.030),
            ("e", (-0.196, 0.070, 0.080), (0.034, 0.078, 0.017), (0, 0, 24)),
            ("e", (-0.196, -0.070, 0.080), (0.034, 0.078, 0.017), (0, 0, -24)),
        ], OMBRE, k=0.02, triangles=420)
        m.argile([("e", (0.052, 0, 0.250), (0.092, 0.098, 0.125), (0, -6, 0)), ("e", (0.050, 0, 0.345), (0.072, 0.078, 0.080))], IVOIRE, k=0.03, triangles=520)
        # Museau tombant, lèvre, narines.
        m.argile([("e", (0.108, 0, 0.452), (0.050, 0.066, 0.046), (0, 22, 0)), ("e", (0.120, 0.030, 0.430), (0.034, 0.036, 0.032)), ("e", (0.120, -0.030, 0.430), (0.034, 0.036, 0.032))], OMBRE, k=0.016, triangles=520)
        m.tube([(0.128, 0.050, 0.404), (0.147, 0.022, 0.397), (0.150, 0, 0.402), (0.147, -0.022, 0.397), (0.128, -0.050, 0.404)], 0.0052, NOIR, pas=8, rond=5)
        for s in (1, -1):
            m.boule(0.0088, NOIR, at=(0.146, 0.017 * s, 0.478), ech=(0.6, 1.0, 0.8), rot=(0, 25, 0), seg=8)
            m.argile([("c", (0.028, 0.098 * s, 0.355), (0.074, 0.168 * s, 0.262), 0.034, 0.026), ("e", (0.084, 0.180 * s, 0.238), (0.022, 0.030, 0.046), (24 * s, 14, 0))], OMBRE, k=0.02, triangles=330)
            # Joues roses.
            m.boule(0.017, Peinture(0xF2A08A, usure=0), at=peau.surface(0.080, 0.075 * s, 0.474)[0], ech=(0.7, 0.5, 0.75), rot=(0, 0, 45 * s), seg=10)
        yeux(m, peau, 0.095, 0.048, 0.515, 0.0165)


def noeuds():
    return pion("dugong", figure)
