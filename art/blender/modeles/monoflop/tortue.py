"""Tortue du lagon, de dos, qui remonte au-dessus d'un corail ras."""

import math

import bmesh
from mathutils import Vector
from tripot.forme import Peinture
from tripot.plateau import CORAIL, IVOIRE, JOUEUR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.34
TRIANGLES = {"": 5000, "_bas": 1300}
A, B, H = 0.220, 0.186, 0.112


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
    # Corail ras : il porte la tortue, mais ne se voit presque pas d'en haut.
    branches = []
    for a, r, z, e in ((0, 0.045, 0.200, 0.028), (125, 0.080, 0.150, 0.022), (235, 0.080, 0.155, 0.022), (60, 0.110, 0.105, 0.018), (180, 0.110, 0.115, 0.018), (300, 0.108, 0.110, 0.018)):
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        c = (x * r * 0.80, y * r * 0.80, 0.05 + (z - 0.05) * 0.5)
        branches += [("c", (x * r * 0.25, y * r * 0.25, 0.050), c, e * 1.15, e), ("c", c, (x * r, y * r, z), e, e * 0.72)]
    m.argile(branches, CORAIL, k=0.012, triangles=420)
    # Elle nage vers le fond du plateau en montant : la caméra, devant et au-dessus, voit toute la carapace.
    with m.pose((0.020, 0, 0.318), (0, -40, 180)):
        m.boule(1.0, OMBRE, ech=(A, B, H), seg=22, coupe=(0, 1))
        m.tube([(A * 1.01 * math.cos(math.tau * i / 14), B * 1.01 * math.sin(math.tau * i / 14), 0.002) for i in range(14)], 0.0165, IVOIRE, rond=6 if m.fin else 4, ferme=True, pas=28)
        # Écailles en pavage : quatre au centre, trois de chaque côté.
        p, r = 0.094, 0.062
        hexa = lambda x, y: [(x + p / math.sqrt(3) * math.sin(math.radians(60 * i)), y + r * math.cos(math.radians(60 * i))) for i in range(6)]
        for i in range(4):
            ecaille(m, hexa((i - 1.5) * p, 0))
        for s in (1, -1):
            for i in range(3):
                ecaille(m, hexa((i - 1) * p, 1.5 * r * s))
        m.argile([("e", (0, 0, -0.012), (A * 0.97, B * 0.97, 0.050))], IVOIRE, k=0.01, triangles=240)
        # Tête large, relevée : on voit ses yeux même de dos.
        tete = m.argile([("c", (0.170, 0, 0.004), (0.228, 0, 0.030), 0.046, 0.042), ("e", (0.252, 0, 0.042), (0.058, 0.051, 0.046), (0, -8, 0)), ("e", (0.288, 0, 0.028), (0.028, 0.030, 0.026))], JOUEUR, k=0.02, triangles=480)
        yeux(m, tete, 0.264, 0.044, 0.066, 0.0155, IVOIRE)
        for s in (1, -1):
            # Nageoires épaisses, en faux devant, en rame derrière ; un bord clair les détache du sol.
            m.argile([("c", (0.110, 0.130 * s, -0.004), (0.118, 0.205 * s, 0.002), 0.044, 0.040), ("e", (0.078, 0.255 * s, 0.000), (0.056, 0.082, 0.026), (6 * s, 0, 34 * s))], JOUEUR, k=0.025, triangles=380)
            m.argile([("e", (0.074, 0.250 * s, 0.012), (0.030, 0.052, 0.020), (6 * s, 0, 34 * s))], OMBRE, k=0.01, triangles=110)
            m.argile([("e", (-0.180, 0.122 * s, -0.008), (0.074, 0.042, 0.022), (0, 0, -34 * s))], JOUEUR, k=0.01, triangles=150)
        m.argile([("c", (-0.200, 0, -0.004), (-0.250, 0, -0.010), 0.020, 0.005)], JOUEUR, k=0.01, triangles=50)


def noeuds():
    return pion("tortue", figure)
