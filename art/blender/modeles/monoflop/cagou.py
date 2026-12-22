"""Cagou : l'oiseau du Caillou, dressé, huppe en éventail, bec et pattes corail."""

import math

from tripot.plateau import CORAIL, IVOIRE, JOUEUR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    # Corps, poitrail, cou et tête d'un seul tenant.
    peau = m.argile([
        ("e", (-0.015, 0, 0.245), (0.135, 0.092, 0.092), (0, -24, 0)),
        ("e", (0.045, 0, 0.285), (0.080, 0.080, 0.088)),
        ("c", (0.060, 0, 0.330), (0.078, 0, 0.420), 0.054, 0.040),
        ("e", (0.088, 0, 0.447), (0.058, 0.047, 0.046), (0, 6, 0)),
        ("c", (-0.120, 0, 0.190), (-0.205, 0, 0.130), 0.046, 0.022),
    ], JOUEUR, k=0.035, triangles=1400)
    # Ailes repliées, trois rémiges qui dépassent.
    for s in (1, -1):
        m.argile([
            ("e", (-0.020, 0.079 * s, 0.262), (0.105, 0.026, 0.062), (0, -26, 6 * s)),
            ("c", (-0.075, 0.080 * s, 0.232), (-0.178, 0.062 * s, 0.152), 0.028, 0.010),
            ("c", (-0.070, 0.082 * s, 0.215), (-0.150, 0.074 * s, 0.140), 0.024, 0.009),
            ("c", (-0.050, 0.083 * s, 0.200), (-0.112, 0.080 * s, 0.140), 0.022, 0.009),
        ], OMBRE, k=0.010, triangles=560)
    # Huppe : sept plumes, la plus haute au milieu.
    n = 7 if m.fin else 5
    for i in range(n):
        u = i / (n - 1) * 2 - 1
        h = 0.128 - 0.030 * u * u
        m.tube([(0.066, 0.012 * u, 0.480), (0.020 - 0.010 * abs(u), 0.034 * u, 0.480 + h * 0.62), (-0.072 + 0.025 * abs(u), 0.092 * u, 0.480 + h)], lambda t: 0.021 * math.sin(math.pi * (0.16 + 0.80 * t)), IVOIRE if i % 2 == 0 else OMBRE, pas=6, rond=7 if m.fin else 5, plat=0.34)
    m.tube([(0.128, 0, 0.440), (0.172, 0, 0.434), (0.214, 0, 0.408)], lambda t: 0.0185 * (1 - t) + 0.003, CORAIL, pas=5, rond=9)
    yeux(m, peau, 0.112, 0.040, 0.460, 0.0135, CORAIL)
    for s in (1, -1):
        m.tube([(-0.012, 0.040 * s, 0.175), (-0.028, 0.045 * s, 0.112), (0.004, 0.047 * s, 0.056)], lambda t: 0.0125 - 0.002 * t, CORAIL, pas=5, rond=7)
        for a, l in ((0, 0.066), (32, 0.054), (-32, 0.054), (180, 0.036))[: 4 if m.fin else 3]:
            c, d = math.cos(math.radians(a)), math.sin(math.radians(a))
            m.tube([(0.004, 0.047 * s, 0.060), (0.004 + l * c, 0.047 * s + l * d, 0.055)], lambda t: 0.0105 - 0.004 * t, CORAIL, pas=1, rond=6)


def noeuds():
    return pion("cagou", figure)
