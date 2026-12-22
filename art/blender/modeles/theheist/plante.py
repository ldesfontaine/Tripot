"""Plante d'intérieur : pot de terre cuite, grandes feuilles qui retombent."""

import math

from tripot.couleurs import TERRE_CUITE
from tripot.forme import Peinture

TAILLE = (0.60, 0.60, 1.10)
TRIANGLES = 900


def feuille(m, cap, incline, long, large, p):
    """Feuille pliée le long de sa nervure, courbée vers le sol."""
    import bmesh

    bm = bmesh.new()
    rangs = []
    n = 4
    for i in range(n + 1):
        t = i / n
        a = math.radians(90 - incline * (0.35 + 0.85 * t))
        x = long * sum(math.cos(math.radians(90 - incline * (0.35 + 0.85 * (k + 0.5) / 20))) for k in range(round(t * 20))) / 20
        z = long * sum(math.sin(math.radians(90 - incline * (0.35 + 0.85 * (k + 0.5) / 20))) for k in range(round(t * 20))) / 20
        w = large * math.sin(math.pi * min(0.97, 0.10 + 0.88 * t)) ** 0.8
        nx, nz = -math.sin(a), math.cos(a)
        rangs.append([bm.verts.new((x + nx * d, y, z + nz * d)) for y, d in ((w, w * 0.45), (0, 0), (-w, w * 0.45))])
    for a, b in zip(rangs, rangs[1:]):
        for j in range(2):
            f = [a[j], a[j + 1], b[j + 1], b[j]]
            bm.faces.new(f)
    dos = bmesh.ops.duplicate(bm, geom=list(bm.faces) + list(bm.edges) + list(bm.verts))
    faces = [f for f in dos["geom"] if isinstance(f, bmesh.types.BMFace)]
    bmesh.ops.reverse_faces(bm, faces=faces)
    for v in {v for f in faces for v in f.verts}:
        v.co.z -= 0.004
    m.ajoute(bm, p, rot=(0, 0, cap), lisse=20, ouvert=True)


def construire(m):
    m.tour([(0, 0), (0.150, 0, 0.015), (0.205, 0.300), (0.222, 0.300, 0.012), (0.228, 0.368, 0.014), (0.196, 0.368), (0.188, 0.335), (0, 0.335)], TERRE_CUITE, seg=16)
    m.tour([(0.196, 0.336), (0.10, 0.350), (0, 0.352)], Peinture(0x4A3527, usure=0), seg=12)
    verts = [Peinture(c, usure=0, bas=b) for c, b in ((0x4F9048, 0x2F6335), (0x67A650, 0x3A7038), (0x3F7F47, 0x2A5832))]
    for i in range(3):
        m.tube([(0, 0, 0.34), (0.02 * math.cos(i * 2.1), 0.02 * math.sin(i * 2.1), 0.50), (0.05 * math.cos(i * 2.1), 0.05 * math.sin(i * 2.1), 0.62)], 0.011, verts[2], pas=2, rond=5)
    plan = [(0, 18, 0.665, 0.080)] + [(i * 72 + 20, 37, 0.625, 0.084) for i in range(5)] + [(i * 60 + 50, 72, 0.385, 0.078) for i in range(6)]
    for i, (cap, inc, l, w) in enumerate(plan):
        with m.pose((0, 0, 0.45 if i < 6 else 0.42)):
            feuille(m, cap, inc, l, w, verts[i % 3])
