"""Dugong en plongée au-dessus de l'herbier : corps en fuseau, mufle large, queue en croissant dressée."""

import math

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, NOIR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    # Le dos fait un arc : tête basse, ventre porté par les herbes, queue relevée.
    ligne = [(0.176, 0.262, 0.058), (0.118, 0.296, 0.072), (0.040, 0.306, 0.098), (-0.040, 0.306, 0.096), (-0.112, 0.348, 0.066), (-0.158, 0.420, 0.040), (-0.176, 0.490, 0.023)]
    peau = m.argile([("c", (x0, 0, z0), (x1, 0, z1), r0, r1) for (x0, z0, r0), (x1, z1, r1) in zip(ligne, ligne[1:])] + [("e", (0.150, 0, 0.274), (0.066, 0.068, 0.060), (0, 22, 0))], JOUEUR, k=0.055, triangles=1300)
    # Queue : deux lobes qui se rejoignent en croissant, vue de face comme un sourire.
    m.argile([
        ("c", (-0.172, 0, 0.476), (-0.180, 0, 0.520), 0.024, 0.024),
        ("c", (-0.180, 0.010, 0.522), (-0.186, 0.092, 0.546), 0.026, 0.021), ("c", (-0.186, 0.092, 0.546), (-0.190, 0.146, 0.592), 0.021, 0.006),
        ("c", (-0.180, -0.010, 0.522), (-0.186, -0.092, 0.546), 0.026, 0.021), ("c", (-0.186, -0.092, 0.546), (-0.190, -0.146, 0.592), 0.021, 0.006),
    ], OMBRE, k=0.018, triangles=520)
    # Mufle : large disque charnu, tourné vers le bas pour brouter.
    with m.pose((0.205, 0, 0.226), (0, 34, 0)):
        mufle = m.argile([("e", (0, 0, 0), (0.042, 0.064, 0.046)), ("e", (0.008, 0.032, -0.022), (0.034, 0.036, 0.034)), ("e", (0.008, -0.032, -0.022), (0.034, 0.036, 0.034))], OMBRE, k=0.018, triangles=470)
        for s in (1, -1):
            q, _ = mufle.surface(0.020, 0.017 * s, 0.050)
            m.boule(0.0085, NOIR, at=q, ech=(1.0, 0.8, 0.5), seg=8)
            for y, z in ((0.030, -0.024), (0.046, -0.016), (0.036, -0.038)) if m.fin else ():
                q, _ = mufle.surface(0.06, y * s, z)
                m.boule(0.0036, IVOIRE, at=q, seg=5)
    yeux(m, peau, 0.176, 0.058, 0.296, 0.0125)
    for s in (1, -1):
        # Nageoires en pagaie, ouvertes vers le bas.
        m.argile([("c", (0.066, 0.080 * s, 0.262), (0.062, 0.134 * s, 0.212), 0.026, 0.024), ("e", (0.050, 0.158 * s, 0.178), (0.034, 0.020, 0.050), (34 * s, 14, 0))], OMBRE, k=0.018, triangles=300)
    # Plis du cou.
    if m.fin:
        for x, z, r in ((0.098, 0.300, 0.0800), (0.078, 0.302, 0.0880)):
            m.tube([(x - 0.020 * math.cos(a), (r + 0.001) * math.sin(a), z + (r + 0.001) * math.cos(a)) for a in (math.radians(-70 + 20 * i) for i in range(8))], 0.0042, OMBRE, pas=12, rond=5)
    # Herbier : rubans verts, plus serrés sous le ventre.
    verts = [Peinture(0x5E9A54, usure=0, bas=0x35663F), Peinture(0x7CB25C, usure=0, bas=0x427A44)]
    n = 12 if m.fin else 7
    for i in range(n):
        a, r = i * 2.4, 0.026 + 0.092 * math.sqrt(i / n)
        x, y = r * math.cos(a), r * math.sin(a)
        h = 0.215 - 0.95 * max(0.0, r - 0.05)
        m.tube([(x, y, 0.046), (x * 1.12 + 0.010, y * 1.12, 0.046 + h * 0.36), (x * 1.05 - 0.012, y * 1.12, 0.046 + h * 0.70), (x * 1.25 + 0.006, y * 1.25, 0.046 + h)], lambda t: 0.0165 * (1 - t) ** 0.6 + 0.002, verts[i % 2], pas=5, rond=4, plat=0.35)


def noeuds():
    return pion("dugong", figure)
