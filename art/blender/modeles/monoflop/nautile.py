"""Nautile : spirale zébrée qui s'ouvre, capuchon, tentacules et un œil curieux."""

import math

import bmesh
from mathutils import Vector
from tripot.plateau import CORAIL, IVOIRE, JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}
TOURS, PAS, R = 2.35, 0.185, 0.222


def figure(m):
    # Spirale logarithmique : la coupe grandit avec le rayon, plus haute que large.
    n, k = (68, 14) if m.fin else (28, 7)
    fin = TOURS * math.tau
    r0 = R / math.exp(PAS * fin)
    angle = lambda i: fin * i / n
    depart = math.radians(-66) - fin
    bm = bmesh.new()
    rangs, bandes = [], {}
    for i in range(n + 1):
        a = angle(i)
        r = r0 * math.exp(PAS * a)
        # La coupe va du tour précédent jusqu'au bord : pas de trou au milieu.
        prec = r * math.exp(-PAS * math.tau) * 0.90 if a > 1.0 else 0.0
        c, h = (r + prec) / 2, (r - prec) / 2
        l = 0.088 * (r / R) ** 0.85
        d = Vector((math.cos(a + depart), 0, math.sin(a + depart)))
        rangs.append([bm.verts.new(d * (c + h * math.cos(math.tau * j / k)) + Vector((0, l * math.sin(math.tau * j / k), 0))) for j in range(k)])
    for i in range(n):
        for j in range(k):
            f = bm.faces.new([rangs[i][j], rangs[i][(j + 1) % k], rangs[i + 1][(j + 1) % k], rangs[i + 1][j]])
            # Les zébrures s'effacent près de l'ouverture et sous le ventre.
            zebre = (i // 2) % 2 == 0 and i < n * 0.90 and math.cos(math.tau * (j + 0.5) / k) > -0.35
            bandes[tuple(round(x, 5) for x in f.calc_center_median())] = (IVOIRE if (i // 2) % 4 == 0 else OMBRE) if zebre else JOUEUR
    bm.faces.new(rangs[0][::-1])
    bm.faces.new(rangs[-1])
    bandes[tuple(round(x, 5) for x in Vector(sum((v.co for v in rangs[-1]), Vector()) / k))] = NOIR
    lire = lambda c: bandes.get(tuple(round(x, 5) for x in c), JOUEUR)
    with m.pose((-0.012, -0.020, 0.418), (0, 0, 72)):
        m.ajoute(bm, lire, lisse=70)
        # Bord de l'ouverture.
        a = fin + depart
        prec = R * math.exp(-PAS * math.tau) * 0.90
        c, h = (R + prec) / 2, (R - prec) / 2
        d = Vector((math.cos(a), 0, math.sin(a)))
        m.tube([d * (c + h * math.cos(math.tau * i / 16)) + Vector((0, 0.088 * math.sin(math.tau * i / 16), 0)) for i in range(16)], 0.0085, IVOIRE, rond=6, ferme=True, brut=True)
        sort = Vector((-math.sin(a), 0, math.cos(a)))
        o = d * c
        P = lambda u, v, w: tuple(o + sort * u + d * w + Vector((0, v, 0)))
        # Capuchon et tête.
        m.argile([("c", P(-0.02, 0, 0.0), P(0.040, 0, 0.0), 0.056, 0.050), ("e", P(0.026, 0, -0.020), (0.054, 0.056, 0.040))], CORAIL, k=0.02, triangles=420)
        for s in (1, -1):
            m.boule(0.031, IVOIRE, at=P(0.036, 0.046 * s, -0.022), seg=12)
            m.boule(0.0205, NOIR, at=P(0.046, 0.058 * s, -0.025), seg=12)
            if m.fin:
                m.boule(0.0065, IVOIRE, at=P(0.060, 0.067 * s, -0.034), seg=6)
        # Tentacules en bouquet, deux longueurs.
        nt = 9 if m.fin else 5
        for i in range(nt):
            b = math.tau * i / nt
            v, w = 0.030 * math.cos(b), 0.022 * math.sin(b) + 0.014
            l = 0.098 if i % 2 == 0 else 0.074
            m.tube([P(0.060, v, w), P(0.066 + l * 0.55, v * 1.8, w * 1.7 + 0.010), P(0.066 + l, v * 2.5, w * 1.5 - 0.004)], lambda t: 0.0125 * (1 - t) + 0.004, CORAIL, pas=5, rond=6 if m.fin else 4)
    # Trois volutes de laiton le portent, comme une vague qui se lève.
    for i in range(3):
        b = math.radians(180 + 120 * i)
        c, d = math.cos(b), math.sin(b)
        m.tube([(0.105 * c, 0.105 * d, 0.052), (0.050 * c, 0.050 * d, 0.095), (0.030 * c, 0.030 * d, 0.150), (0.058 * c, 0.058 * d, 0.205)], lambda t: 0.0165 - 0.006 * t, LAITON, pas=7, rond=7)
    m.boule(0.030, LAITON, at=(0, 0, 0.150), ech=(1, 1, 0.5), seg=12)


def noeuds():
    return pion("nautile", figure)
