"""Tortue du lagon, qui remonte au-dessus d'une patate de corail."""

import math

import bmesh
from mathutils import Vector
from tripot.forme import Peinture
from tripot.plateau import CORAIL, IVOIRE, JOUEUR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.34
TRIANGLES = {"": 5000, "_bas": 1300}
A, B, H = 0.178, 0.152, 0.092


def dome(u, v, e=0.0):
    """Point de la carapace au-dessus de (u, v)."""
    d = min(0.995, (u / A) ** 2 + (v / B) ** 2)
    n = Vector((u / A**2, v / B**2, math.sqrt(1 - d) / H)).normalized()
    return Vector((u, v, H * math.sqrt(1 - d))) + n * e


def ecaille(m, contour):
    """Une plaque de la carapace : bord fondu, dessus relevé."""
    c = sum((Vector((x, y)) for x, y in contour), Vector((0, 0))) / len(contour)
    bm = bmesh.new()
    rangs = [[bm.verts.new(dome(*(c + (Vector(p) - c) * k), e)) for p in contour] for k, e in (((0.93, -0.004), (0.88, 0.0075), (0.62, 0.0115)) if m.fin else ((0.93, -0.004), (0.84, 0.010)))]
    n = len(contour)
    for a, b in zip(rangs, rangs[1:]):
        for i in range(n):
            bm.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]])
    bm.faces.new(rangs[-1])
    if (Vector(contour[1]) - Vector(contour[0])).cross(Vector(contour[2]) - Vector(contour[1])) < 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    m.ajoute(bm, JOUEUR, lisse=48, ouvert=True)


def figure(m):
    # Corail branchu : il porte la tortue sans tige.
    branches = []
    for a, r, z, e in ((10, 0.030, 0.270, 0.024), (130, 0.080, 0.185, 0.019), (250, 0.078, 0.200, 0.018), (70, 0.112, 0.130, 0.016), (195, 0.118, 0.128, 0.016), (315, 0.110, 0.140, 0.016)):
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        branches += [("c", (x * r * 0.25, y * r * 0.25, 0.050), (x * r * 0.80, y * r * 0.80, 0.05 + (z - 0.05) * 0.5), e * 1.15, e), ("c", (x * r * 0.80, y * r * 0.80, 0.05 + (z - 0.05) * 0.5), (x * r, y * r, z), e, e * 0.72)]
    m.argile(branches, CORAIL, k=0.012, triangles=600)
    with m.pose((-0.005, 0, 0.330), (0, -40, 0)):
        m.boule(1.0, OMBRE, ech=(A, B, H), seg=22, coupe=(0, 1))
        m.tube([(A * 1.02 * math.cos(math.tau * i / 14), B * 1.03 * math.sin(math.tau * i / 14), 0.002) for i in range(14)], 0.0165, JOUEUR, rond=6 if m.fin else 4, ferme=True, pas=28)
        # Cinq plaques au centre, quatre de chaque côté.
        hexa = lambda x, y, r, k=1.0: [(x + r * k * math.cos(math.radians(60 * i)), y + r * math.sin(math.radians(60 * i))) for i in range(6)]
        for x, r in ((-0.118, 0.046), (-0.042, 0.054), (0.042, 0.054), (0.118, 0.046)):
            ecaille(m, hexa(x, 0, r, 0.86))
        for s in (1, -1):
            for x, y, r in ((-0.084, 0.076, 0.045), (0.0, 0.092, 0.049), (0.084, 0.076, 0.045)):
                ecaille(m, hexa(x, y * s, r, 1.0)[::s])
        m.argile([("e", (0, 0, -0.012), (A * 0.97, B * 0.97, 0.046))], IVOIRE, k=0.01, triangles=300)
        # Tête et cou.
        tete = m.argile([("c", (0.140, 0, 0.004), (0.212, 0, 0.030), 0.040, 0.034), ("e", (0.236, 0, 0.040), (0.054, 0.044, 0.042), (0, -8, 0)), ("e", (0.270, 0, 0.024), (0.026, 0.026, 0.022))], IVOIRE, k=0.02, triangles=480)
        m.argile([("e", (0.232, 0, 0.058), (0.043, 0.036, 0.030), (0, -8, 0))], OMBRE, k=0.01, triangles=170)
        yeux(m, tete, 0.256, 0.038, 0.050, 0.0135)
        for s in (1, -1):
            # Nageoires avant en faux, arrière en rame.
            m.argile([("c", (0.095, 0.110 * s, -0.008), (0.112, 0.190 * s, -0.004), 0.034, 0.030), ("e", (0.080, 0.238 * s, -0.012), (0.044, 0.085, 0.016), (6 * s, 0, 34 * s))], IVOIRE, k=0.02, triangles=330)
            m.argile([("e", (0.088, 0.225 * s, -0.002), (0.028, 0.066, 0.012), (6 * s, 0, 34 * s))], OMBRE, k=0.01, triangles=110)
            m.argile([("e", (-0.150, 0.098 * s, -0.014), (0.060, 0.030, 0.014), (0, 0, -34 * s))], IVOIRE, k=0.01, triangles=130)
        m.argile([("c", (-0.165, 0, -0.008), (-0.212, 0, -0.014), 0.016, 0.004)], IVOIRE, k=0.01, triangles=50)


def noeuds():
    return pion("tortue", figure)
