"""Nautile de profil : coquille plate en spirale, flammes rayonnantes, petite tête à l'ouverture."""

import math

import bmesh
from mathutils import Vector
from tripot.plateau import CORAIL, IVOIRE, JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}
# Une coquille de nautile triple de rayon à chaque tour, et chaque tour recouvre le précédent.
TOURS, PAS, R = 1.30, math.log(2.9) / math.tau, 0.262
OUVERTURE = math.radians(-74)


def figure(m):
    n, k = (66, 16) if m.fin else (30, 8)
    fin = TOURS * math.tau
    bm = bmesh.new()

    def coupe(i, dehors=1.0):
        a0 = fin * i / n
        r = R * math.exp(PAS * (a0 - fin))
        d = Vector((math.cos(a0 - fin + OUVERTURE), 0, math.sin(a0 - fin + OUVERTURE)))
        # Les lignes de la coquille s'inclinent vers l'ombilic, sauf au bord de l'ouverture.
        couche = 0.42 * min(1.0, (n - i) / (n * 0.16))
        out = []
        for j in range(k):
            c, s = math.cos(math.tau * j / k), math.sin(math.tau * j / k)
            # Du creux de l'ombilic au bord : une lentille, plus large au tiers extérieur.
            rho = r * (0.545 + 0.455 * c)
            a = a0 - fin + OUVERTURE - couche * (1 - c) / 2
            out.append(Vector((math.cos(a), 0, math.sin(a))) * rho * dehors + Vector((0, r * 0.355 * s * (1.0 + 0.10 * c), 0)))
        return out, d, r

    rangs = [[bm.verts.new(p) for p in coupe(i)[0]] for i in range(n + 1)]
    teintes = {}
    cle = lambda c: tuple(round(x, 5) for x in c)
    large = 5 if m.fin else 3
    for i in range(n):
        for j in range(k):
            f = bm.faces.new([rangs[i][j], rangs[i][(j + 1) % k], rangs[i + 1][(j + 1) % k], rangs[i + 1][j]])
            c = math.cos(math.tau * (j + 0.5) / k)
            # Flammes de largeur inégale, plus courtes une fois sur deux ; la lèvre reste claire.
            flamme = i % large < large * 0.6 and i < n * 0.88 and c > (-0.80 if (i // large) % 2 else -0.30)
            teintes[cle(f.calc_center_median())] = JOUEUR if flamme else IVOIRE
    bm.faces.new(rangs[0][::-1])
    bout = bm.faces.new(rangs[-1])
    teintes[cle(bout.calc_center_median())] = NOIR

    with m.pose((-0.004, 0.012, 0.414), (0, 0, 68)):
        m.ajoute(bm, lambda c: teintes.get(cle(c), JOUEUR), lisse=70)
        bord, d, r = coupe(n)
        m.tube(bord, 0.0075, OMBRE, rond=6 if m.fin else 4, ferme=True, brut=True)
        # L'ombilic, un bouton de nacre de chaque côté.
        for s in (1, -1):
            m.boule(0.024, OMBRE, at=(0, 0.052 * s, 0), ech=(1, 0.55, 1), seg=12)
        sort = Vector((-d.z, 0, d.x))
        o = d * r * 0.62
        P = lambda u, v, w: tuple(o + sort * u + d * w + Vector((0, v, 0)))
        # Capuchon, tête, yeux : le tiers de l'ouverture, pas plus.
        m.argile([("e", P(0.012, 0, -0.020), (0.046, 0.052, 0.040)), ("c", P(-0.02, 0, 0.022), P(0.030, 0, 0.020), 0.044, 0.036)], CORAIL, k=0.02, triangles=260)
        for s in (1, -1):
            m.boule(0.0185, IVOIRE, at=P(0.026, 0.040 * s, 0.008), seg=12)
            m.boule(0.0115, NOIR, at=P(0.033, 0.0495 * s, 0.008), seg=10)
        nt = 10 if m.fin else 5
        for i in range(nt):
            b = math.tau * i / nt
            v, w = 0.024 * math.cos(b), 0.018 * math.sin(b) + 0.022
            l = 0.066 if i % 2 == 0 else 0.050
            m.tube([P(0.048, v, w), P(0.052 + l * 0.55, v * 1.7, w * 1.25), P(0.052 + l, v * 2.2, w * 1.15 - 0.010)], lambda t: 0.0085 * (1 - t) + 0.003, CORAIL, pas=4, rond=6 if m.fin else 4)
    # Trois volutes de laiton le portent, comme une vague qui se lève.
    for i in range(3):
        b = math.radians(180 + 120 * i)
        c, e = math.cos(b), math.sin(b)
        m.tube([(0.100 * c, 0.100 * e, 0.052), (0.050 * c, 0.050 * e, 0.080), (0.032 * c, 0.032 * e, 0.118), (0.050 * c, 0.050 * e, 0.166)], lambda t: 0.0160 - 0.006 * t, LAITON, pas=6, rond=7 if m.fin else 5)


def noeuds():
    return pion("nautile", figure)
