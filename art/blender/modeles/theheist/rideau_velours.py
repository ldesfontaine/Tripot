"""
Rideau de velours du casino, 3,00 × 2,80 m, opaque, plis profonds, sur tringle de laiton. Origine : au sol, au milieu.
"""

import math

import bmesh

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (3.00, 0.20, 2.80)
TRIANGLES = 1800
VELOURS = Peinture(0x9A2634, usure=0.0)
OR = Peinture(0xC8A04A, brille=0.5, usure=0.2)
PLIS = 10


def pan(m, z0, z1, peinture, gonfle=1.0, dehors=0.0, rangs=(0.0, 0.34, 0.74, 1.0)):
    """Surface plissée fermée, des deux côtés, entre z0 et z1."""
    n = PLIS * 6  # six facettes par pli
    bm = bmesh.new()
    faces = []
    for d in (0.012 + dehors, -0.012 - dehors):
        g = []
        for i in range(n + 1):
            t = i / n
            y = -1.45 + 2.90 * t
            v = math.sin(t * PLIS * 2 * math.pi)
            col = []
            for r in rangs:
                z = z0 + (z1 - z0) * r
                h = z / 2.75
                # Serrés en haut sous la tringle, amples et irréguliers vers le bas.
                amp = (0.085 - 0.043 * h**3) * (1 + 0.16 * math.sin(t * 17 + 1.3) * (1 - h)) * gonfle
                col.append(bm.verts.new((v * amp + d, y, z)))
            g.append(col)
        faces.append(g)
    a, b = faces
    k = len(rangs) - 1
    for i in range(n):
        for j in range(k):
            bm.faces.new([a[i][j], a[i + 1][j], a[i + 1][j + 1], a[i][j + 1]])
            bm.faces.new([b[i][j], b[i][j + 1], b[i + 1][j + 1], b[i + 1][j]])
        bm.faces.new([a[i][0], b[i][0], b[i + 1][0], a[i + 1][0]])
        bm.faces.new([a[i][k], a[i + 1][k], b[i + 1][k], b[i][k]])
    for i in (0, n):
        for j in range(k):
            q = [a[i][j], a[i][j + 1], b[i][j + 1], b[i][j]]
            bm.faces.new(q if i == 0 else q[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    m.ajoute(bm, peinture, lisse=60, ouvert=True)


def construire(m):
    pan(m, 0.0, 2.71, VELOURS)
    pan(m, 0.09, 0.15, OR, gonfle=1.02, dehors=0.004, rangs=(0.0, 1.0))
    m.cyl(0.022, 2.92, LAITON, at=(0, -1.46, 2.755), rot=(-90, 0, 0), seg=8, b=0)
    for s in (1, -1):
        m.boule(0.045, LAITON, at=(0, s * 1.455, 2.755), seg=8)
    for i in range(PLIS + 1):
        # Agrafes de laiton : la tête du rideau pend sous la tringle.
        m.boite(0.050, 0.022, 0.085, LAITON, at=(0, -1.40 + 2.80 * i / PLIS, 2.70), b=0, pied=True)
