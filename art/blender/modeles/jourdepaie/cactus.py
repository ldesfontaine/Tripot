"""Cactus à côtes dans son pot, deux bras, une fleur."""

import math

import bmesh
from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, LAITON, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.25
TRIANGLES = {"": 5000, "_bas": 1300}


def colonne(m, axe, rayon, cotes, tranches, p):
    """Tige à côtes le long d'un axe (points), rayon selon t."""
    from mathutils import Vector
    from tripot.forme import courbe

    c = [Vector(q) for q in courbe(axe, tranches)]
    k = cotes * 2
    bm = bmesh.new()
    rangs = []
    for i, q in enumerate(c):
        d = (c[min(len(c) - 1, i + 1)] - c[max(0, i - 1)]).normalized()
        u = (Vector((1, 0, 0)) - d * d.x).normalized()
        w = d.cross(u)
        r = rayon(i / tranches)
        rangs.append([bm.verts.new(q + (u * math.cos(math.tau * j / k) + w * math.sin(math.tau * j / k)) * r * (1.0 if j % 2 == 0 else 0.80)) for j in range(k)])
    for a, b in zip(rangs, rangs[1:]):
        for j in range(k):
            bm.faces.new([a[j], a[(j + 1) % k], b[(j + 1) % k], b[j]])
    bm.faces.new(rangs[0][::-1])
    bm.faces.new(rangs[-1])
    m.ajoute(bm, p, lisse=75)


def figure(m):
    dome = lambda r, debut=0.55: lambda t: r * (math.sqrt(max(0.0, 1 - ((t - debut) / (1 - debut)) ** 2)) * 0.97 + 0.03 if t > debut else 0.86 + 0.14 * math.sin(math.pi / 2 * t / debut))
    # Pot émaillé, bandeau de laiton, terreau, cailloux.
    m.tour([(0, 0.048), (0.096, 0.048, 0.008), (0.126, 0.168), (0.146, 0.170, 0.006), (0.148, 0.206, 0.008), (0.128, 0.206), (0.124, 0.192)], IVOIRE, seg=28, lisse=45, ouvert=True)
    m.tour([(0.1085, 0.090), (0.1125, 0.106)], LAITON, seg=28, ouvert=True)
    m.tour([(0.1255, 0.194), (0.06, 0.204), (0, 0.206)], Peinture(0x5B4030, usure=0), seg=20, ouvert=True)
    for i in range(9 if m.fin else 0):
        a = i * 2.4
        m.boule(0.013 + 0.004 * (i % 3), Peinture((0xD8CDBB, 0xB9A58E, 0xEDE4D4)[i % 3], usure=0), at=(0.104 * math.cos(a), 0.104 * math.sin(a), 0.202), ech=(1, 1, 0.7), seg=6)
    colonne(m, [(0, 0, 0.190), (0, 0, 0.350), (0, 0, 0.512)], dome(0.082), 11 if m.fin else 7, 12 if m.fin else 6, JOUEUR)
    n, k = (8, 11) if m.fin else (6, 5)
    colonne(m, [(0.0, 0.060, 0.300), (0.0, 0.142, 0.306), (0.0, 0.160, 0.370), (0.0, 0.160, 0.452)], dome(0.040, 0.75), n, k, OMBRE)
    colonne(m, [(0.0, -0.060, 0.345), (0.0, -0.128, 0.350), (0.0, -0.144, 0.395), (0.0, -0.144, 0.440)], dome(0.034, 0.75), n, k, OMBRE)
    # Piquants : de petites croix claires sur les côtes.
    if m.fin:
        for i in range(11):
            a = math.tau * i / 11
            for z in (0.262, 0.325, 0.388, 0.448):
                r = 0.080 if z < 0.42 else 0.071
                m.boite(0.004, 0.015, 0.0035, IVOIRE, at=(r * math.cos(a), r * math.sin(a), z + 0.012 * (i % 2)), rot=(40, 0, math.degrees(a)), b=0)
    # Fleur : pétales pointus, cœur de laiton.
    rose, cle = Peinture(0xF28CA6, usure=0), Peinture(0xFFD3DC, usure=0)
    with m.pose((0.022, 0.018, 0.506), (-12, 14, 0)):
        for i in range(8 if m.fin else 6):
            a = 360 * i / (8 if m.fin else 6)
            with m.pose(rot=(0, 0, a)):
                m.tube([(0.004, 0, 0.0), (0.030, 0, 0.018), (0.050, 0, 0.038)], lambda t: 0.0145 * math.sin(math.pi * (0.22 + 0.74 * t)), rose if i % 2 else cle, pas=3, rond=6, plat=0.32)
        m.boule(0.014, LAITON, at=(0, 0, 0.016), seg=10)


def noeuds():
    return pion("cactus", figure)
