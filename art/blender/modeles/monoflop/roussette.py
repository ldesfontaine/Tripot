"""Roussette, ailes déployées, juchée sur une souche : museau de renard, collier clair."""

import math

import bmesh
from mathutils import Vector
from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, NOIR, OMBRE, pion, yeux

HAUTEUR, RAYON = (0.53, 0.64), 0.34
TRIANGLES = {"": 5000, "_bas": 1300}


def aile(m, s):
    """Membrane tendue entre cinq rayons, festonnée entre les doigts."""
    epaule, poignet = Vector((0.005, 0.050, 0.392)), Vector((0.045, 0.170, 0.492))
    doigts = [Vector(p) for p in ((0.080, 0.308, 0.470), (0.086, 0.318, 0.330), (0.066, 0.250, 0.205), (0.030, 0.150, 0.150), (-0.005, 0.062, 0.175))]
    bout = [poignet] + doigts
    centre = epaule
    n = 4 if m.fin else 2
    bord = []
    for i, (a, b) in enumerate(zip(bout, bout[1:])):
        creux = 0.0 if i == 0 else 0.17
        for j in range(n):
            t = j / n
            p = a.lerp(b, t)
            bord.append(p.lerp(centre, creux * 4 * t * (1 - t)))
    bord.append(bout[-1])
    rayons = 4 if m.fin else 2
    for face, e in ((1, 0.0045), (-1, -0.0045)):
        bm = bmesh.new()
        rangs = []
        for i in range(1, rayons + 1):
            t = i / rayons
            rang = []
            for p in bord:
                q = centre.lerp(p, t)
                # Bombée vers l'arrière, comme gonflée par l'air.
                q = q + Vector((-0.045 * math.sin(math.pi * t) + (e if i < rayons else 0), 0, 0))
                rang.append(bm.verts.new((q.x, q.y * s, q.z)))
            rangs.append(rang)
        pole = bm.verts.new((centre.x + e, centre.y * s, centre.z))
        sens = face * s
        for j in range(len(bord) - 1):
            q = [pole, rangs[0][j], rangs[0][j + 1]]
            bm.faces.new(q if sens < 0 else q[::-1])
            for a, b in zip(rangs, rangs[1:]):
                q = [a[j], b[j], b[j + 1], a[j + 1]]
                bm.faces.new(q if sens < 0 else q[::-1])
        m.ajoute(bm, JOUEUR, lisse=70, ouvert=True)
    # Bras et doigts, devant la membrane.
    v = lambda p, dx=0.006: (p.x + dx, p.y * s, p.z)
    coude = Vector((0.022, 0.108, 0.420))
    m.tube([v(epaule), v(coude), v(poignet)], lambda t: 0.0175 - 0.005 * t, OMBRE, pas=5, rond=7)
    for d in doigts[:4]:
        mil = poignet.lerp(d, 0.5) + Vector((-0.020, 0, 0.012))
        m.tube([v(poignet), v(mil), v(d)], lambda t: 0.0095 * (1 - t) + 0.0035, OMBRE, pas=5, rond=5 if m.fin else 3)
    m.tube([v(poignet), (poignet.x + 0.018, poignet.y * s, poignet.z + 0.040)], lambda t: 0.009 - 0.006 * t, IVOIRE, pas=2, rond=5)


def figure(m):
    ecorce = Peinture(0x7B5137, usure=0.2, bas=0x573725)
    m.tour([(0, 0.045), (0.092, 0.045), (0.070, 0.085), (0.064, 0.135, 0.010), (0, 0.138)], ecorce, seg=14, lisse=30)
    m.tour([(0.046, 0.1385), (0, 0.1395)], Peinture(0xD0A273, usure=0), seg=12, ouvert=True)
    for s in (1, -1):
        aile(m, s)
        m.tube([(0.002, 0.032 * s, 0.205), (0.022, 0.034 * s, 0.170), (0.030, 0.034 * s, 0.142)], lambda t: 0.015 - 0.004 * t, OMBRE, pas=3, rond=7)
        for a in (-24, 6, 34) if m.fin else ():
            c, d = math.cos(math.radians(a * s)), math.sin(math.radians(a * s))
            m.tube([(0.030, 0.034 * s, 0.146), (0.030 + 0.030 * c, 0.034 * s + 0.030 * d, 0.141), (0.030 + 0.040 * c, 0.034 * s + 0.040 * d, 0.126)], lambda t: 0.0075 - 0.004 * t, NOIR, pas=2, rond=5)
    m.argile([("e", (0.0, 0, 0.285), (0.066, 0.070, 0.105)), ("e", (0.004, 0, 0.345), (0.066, 0.080, 0.062)), ("e", (0.0, 0, 0.210), (0.044, 0.050, 0.046))], OMBRE, k=0.03, triangles=560)
    # Collier clair, ventre.
    m.argile([("e", (0.018, 0, 0.392), (0.062, 0.072, 0.034), (0, 12, 0)), ("e", (0.040, 0, 0.315), (0.042, 0.046, 0.095))], IVOIRE, k=0.03, triangles=310)
    # Tête : crâne rond, museau fin, grandes oreilles.
    tete = m.argile([("e", (0.020, 0, 0.460), (0.060, 0.057, 0.055)), ("c", (0.055, 0, 0.450), (0.118, 0, 0.433), 0.034, 0.018), ("e", (0.030, 0.032, 0.447), (0.030, 0.026, 0.026)), ("e", (0.030, -0.032, 0.447), (0.030, 0.026, 0.026))], OMBRE, k=0.022, triangles=620)
    m.boule(0.0125, NOIR, at=(0.134, 0, 0.437), ech=(0.8, 1.15, 0.9), seg=10)
    yeux(m, tete, 0.066, 0.0345, 0.476, 0.0140, Peinture(0xF0B050, usure=0))
    for s in (1, -1):
        m.argile([("c", (0.006, 0.036 * s, 0.497), (-0.004, 0.055 * s, 0.548), 0.024, 0.008)], OMBRE, k=0.01, triangles=150)
        if m.fin:
            m.argile([("c", (0.021, 0.038 * s, 0.503), (0.007, 0.0535 * s, 0.540), 0.0155, 0.005)], Peinture(0xE3A58C, usure=0), k=0.01, triangles=90)


def noeuds():
    return pion("roussette", figure)
