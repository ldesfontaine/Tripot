"""Cagou : l'oiseau du Caillou, dressé, huppe en éventail, bec et pattes corail."""

import math

from tripot.plateau import CORAIL, IVOIRE, JOUEUR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    # Tout ce qui est plumes s'élargit : vu d'en haut et de loin, c'est la largeur qui fait la silhouette.
    with m.pose(ech=(1.08, 1.30, 1.03)):
        plumes(m)
    for s in (1, -1):
        m.tube([(-0.012, 0.052 * s, 0.180), (-0.028, 0.057 * s, 0.112), (0.004, 0.060 * s, 0.056)], lambda t: 0.0155 - 0.002 * t, CORAIL, pas=5, rond=7)
        for a, l in ((0, 0.070), (32, 0.058), (-32, 0.058), (180, 0.038))[: 4 if m.fin else 3]:
            c, d = math.cos(math.radians(a)), math.sin(math.radians(a))
            m.tube([(0.004, 0.060 * s, 0.060), (0.004 + l * c, 0.060 * s + l * d, 0.055)], lambda t: 0.0125 - 0.004 * t, CORAIL, pas=1, rond=6)


def plumes(m):
    # Corps, poitrail, cou et tête d'un seul tenant.
    peau = m.argile([
        ("e", (-0.015, 0, 0.245), (0.138, 0.094, 0.096), (0, -24, 0)),
        ("e", (0.045, 0, 0.285), (0.084, 0.082, 0.090)),
        ("c", (0.060, 0, 0.330), (0.078, 0, 0.420), 0.058, 0.044),
        ("e", (0.086, 0, 0.447), (0.062, 0.048, 0.049), (0, 6, 0)),
        ("c", (-0.120, 0, 0.190), (-0.205, 0, 0.130), 0.050, 0.026),
    ], JOUEUR, k=0.035, triangles=1300)
    # Ailes à la couleur du joueur, seules les rémiges sont sombres.
    for s in (1, -1):
        m.argile([("e", (-0.018, 0.080 * s, 0.264), (0.104, 0.027, 0.062), (0, -26, 6 * s))], JOUEUR, k=0.010, triangles=260)
        m.argile([
            ("c", (-0.070, 0.081 * s, 0.232), (-0.178, 0.062 * s, 0.152), 0.027, 0.011),
            ("c", (-0.064, 0.083 * s, 0.212), (-0.150, 0.074 * s, 0.140), 0.023, 0.010),
            ("c", (-0.044, 0.084 * s, 0.198), (-0.112, 0.080 * s, 0.140), 0.021, 0.010),
        ], OMBRE, k=0.008, triangles=380)
    # Huppe en éventail : sept plumes larges à la couleur du joueur, claires et sombres, une seule ivoire au milieu.
    n = 7 if m.fin else 5
    for i in range(n):
        u = i / (n - 1) * 2 - 1
        h = 0.128 - 0.026 * u * u
        m.tube([(0.066, 0.014 * u, 0.480), (0.016 - 0.012 * abs(u), 0.042 * u, 0.480 + h * 0.58), (-0.088 + 0.030 * abs(u), 0.112 * u, 0.480 + h)], lambda t: 0.028 * math.sin(math.pi * (0.16 + 0.78 * t)), IVOIRE if 2 * i == n - 1 else (JOUEUR, OMBRE)[i % 2 if i < n / 2 else (n - 1 - i) % 2], pas=6, rond=7 if m.fin else 5, plat=0.36)
    m.tube([(0.128, 0, 0.440), (0.172, 0, 0.434), (0.214, 0, 0.408)], lambda t: 0.0205 * (1 - t) + 0.003, CORAIL, pas=5, rond=9)
    yeux(m, peau, 0.112, 0.040, 0.462, 0.0135, CORAIL)


def noeuds():
    return pion("cagou", figure)
