"""Dé en résine ivoire : arêtes rondes, points creusés dans la matière. Centré sur l'origine."""

import math

import bmesh
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from tripot.forme import Peinture

TRIANGLES = 2500
COTE, CONGE = 0.50, 0.085
ECART = 0.117
POINTS = {
    1: [(0, 0)],
    2: [(-1, -1), (1, 1)],
    3: [(-1, -1), (0, 0), (1, 1)],
    4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
    5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)],
    6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)],
}
# Normales dans le repère de l'atelier : jeu +Y = z, +X = y, +Z = x.
FACES = {1: (0, 0, 1), 6: (0, 0, -1), 2: (0, 1, 0), 5: (0, -1, 0), 3: (1, 0, 0), 4: (-1, 0, 0)}


def construire(m):
    ivoire, prune, brique = Peinture(0xF6EDDC, usure=0), Peinture(0x2B1A33, usure=0), Peinture(0xC8452A, usure=0)
    m.sol = False
    demi, plat = COTE / 2, COTE / 2 - CONGE
    corps = bmesh.new()
    bmesh.ops.create_cube(corps, size=COTE)
    bmesh.ops.bevel(corps, geom=list(corps.edges), offset=CONGE, offset_type="OFFSET", segments=5, profile=0.5, affect="EDGES")
    bmesh.ops.delete(corps, geom=[f for f in corps.faces if f.calc_area() > 0.05], context="FACES_ONLY")
    for v, n in FACES.items():
        n = Vector(n)
        u = Vector((0, 0, 1)).cross(n) if abs(n.z) < 0.5 else Vector((1, 0, 0))
        w = n.cross(u)
        r, seg = (0.062, 20) if v == 1 else (0.043, 14)
        # Face plate percée : triangulation contrainte par les cercles.
        pts = [Vector(p) for p in ((-plat, -plat), (plat, -plat), (plat, plat), (-plat, plat))]
        bords = [(0, 1), (1, 2), (2, 3), (3, 0)]
        for x, y in POINTS[v]:
            d = len(pts)
            pts += [Vector((x * ECART + r * math.cos(math.tau * i / seg), y * ECART + r * math.sin(math.tau * i / seg))) for i in range(seg)]
            bords += [(d + i, d + (i + 1) % seg) for i in range(seg)]
        sortie = delaunay_2d_cdt(pts, bords, [], 0, 1e-6)
        ou = lambda p, h=0.0: u * p[0] + w * p[1] + n * (demi - h)
        vs = [corps.verts.new(ou(p)) for p in sortie[0]]
        for f in sortie[2]:
            c = sum((sortie[0][i] for i in f), Vector((0, 0))) / len(f)
            if any((c - Vector((x, y)) * ECART).length < r * 0.97 for x, y in POINTS[v]):
                continue
            g = corps.faces.new([vs[i] for i in f])
            g.normal_update()
            if g.normal.dot(n) < 0:
                g.normal_flip()
        # Cuvettes.
        for x, y in POINTS[v]:
            bm = bmesh.new()
            rangs = []
            for k, h in ((1.0, 0.0), (0.86, 0.013), (0.55, 0.023)):
                rangs.append([bm.verts.new(ou((x * ECART + r * k * math.cos(math.tau * i / seg), y * ECART + r * k * math.sin(math.tau * i / seg)), h)) for i in range(seg)])
            fond = bm.verts.new(ou((x * ECART, y * ECART), 0.026))
            for a, b in zip(rangs, rangs[1:]):
                for i in range(seg):
                    bm.faces.new([a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]])
            for i in range(seg):
                bm.faces.new([rangs[-1][i], rangs[-1][(i + 1) % seg], fond])
            m.ajoute(bm, brique if v == 1 else prune, lisse=60, ouvert=True)
    bmesh.ops.remove_doubles(corps, verts=list(corps.verts), dist=1e-5)
    m.ajoute(corps, ivoire, lisse=60, ouvert=True)
