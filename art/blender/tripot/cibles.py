"""Les trois objets à voler. Chacun est posé sur l'origine, son dos vers -x : il se porte aussi dans le dos du voleur."""

import math

from .couleurs import ACIER_SOMBRE, FONTE, LAITON, PLASTIQUE_NOIR
from .forme import Peinture, Section as S, Volume

OR = Peinture(0xF0BE4E, brille=0.9, usure=0.35)
EMERAUDE = Peinture(0x35B878, brille=0.9, lueur=0.35, usure=0)
VELOURS = Peinture(0x7A2230, usure=0.1)
CLAIR = Peinture(0xE9DFCB, usure=0.2)
JETONS = (0xC23B2E, 0x2F6CB0, 0x2E8B5E, 0xEDE6D6, 0x8A4FA0)


def buste(m, vrai=True):
    """Présentoir de cou, 0,33 m, posé sur l'origine."""
    v = Volume([S(0.020, 0.080, 0.145), S(0.075, 0.090, 0.160), S(0.150, 0.080, 0.145), S(0.205, 0.053, 0.082), S(0.250, 0.043, 0.049), S(0.315, 0.041, 0.045)])
    m.volume(v, CLAIR, tranches=6, tour=14, bouts=(0, 0.02))
    m.cyl(0.095, 0.022, LAITON, seg=14, b=0)
    if vrai:
        rang = lambda a: v.point(v.en_z(0.240 - 0.105 * math.cos(a) ** 2 if math.cos(a) > 0 else 0.240), a, 0.008)
        m.tube([rang(math.tau * i / 20) for i in range(20)], 0.0095, OR, rond=4, ferme=True, brut=True)
        for i in range(-3, 4):
            p, r = rang(i * 0.34), 0.031 if i == 0 else 0.018 - 0.001 * abs(i)
            m.boule(r, EMERAUDE, at=(p[0] + 0.012, p[1], p[2] - r * 1.1), ech=(0.7, 1, 1.25), seg=8 if i == 0 else 6)
    return v


def collier(m):
    """Le collier déborde d'une bourse de velours : 0,34 m de haut."""
    with m.pose((0, 0, 0.345)):
        v = Volume([S(-0.345, 0.050, 0.060), S(-0.305, 0.088, 0.105), S(-0.220, 0.094, 0.118), S(-0.140, 0.062, 0.075), S(-0.095, 0.034, 0.038), S(-0.060, 0.050, 0.056), S(-0.030, 0.056, 0.064)])
        m.volume(v, VELOURS, tranches=8, tour=12)
        m.tore(0.040, 0.008, OR, at=(0, 0, -0.098), seg=12, rond=4)
        m.tube([(0.02, 0.03, -0.05), (0.075, 0.075, -0.06), (0.112, 0.090, -0.14), (0.118, 0.038, -0.225), (0.118, -0.038, -0.225), (0.112, -0.090, -0.14), (0.075, -0.075, -0.06), (0.02, -0.03, -0.05)], 0.0105, OR, pas=18, rond=4)
        for y, z, r in ((0, -0.262, 0.034), (0.050, -0.236, 0.020), (-0.050, -0.236, 0.020), (0.085, -0.180, 0.018), (-0.085, -0.180, 0.018)):
            m.boule(r, EMERAUDE, at=(0.130, y, z), ech=(0.7, 1, 1.25), seg=8)


def pile(m, x, y, z, n, c, r=0.032, couche=False):
    """Pile de jetons : tranche rayée de clair."""
    h = 0.013 * n
    with m.pose((x, y, z), (0, 90, 0) if couche else (0, 0, 0)):
        m.cyl(r, h, Peinture(c, usure=0.15), seg=10, b=0)
        for k in range(1, n, 2):
            m.tour([(r + 0.0012, 0.013 * k + 0.001), (r + 0.0012, 0.013 * k + 0.012)], CLAIR, seg=10, ouvert=True)


def jetons(m):
    """Mallette de croupier ouverte : cinq rangs de jetons debout dans leurs gouttières, 0,46 × 0,16 × 0,36 m."""
    noyer = Peinture(0x5A2F22, usure=0.4)
    m.boite(0.035, 0.46, 0.34, noyer, at=(-0.060, 0, 0), b=0.010, pied=True)
    for z in (0.0, 0.316):
        m.boite(0.150, 0.46, 0.028, noyer, at=(0, 0, z), b=0.006, pied=True)
    for y in (0.217, -0.217):
        m.boite(0.150, 0.028, 0.34, noyer, at=(0, y, 0), b=0.006, pied=True)
        for z in (0.0, 0.302):
            m.boite(0.156, 0.044, 0.044, LAITON, at=(0, y * 1.0 + (0.006 if y > 0 else -0.006), z), b=0, pied=True)
    m.boite(0.012, 0.41, 0.29, VELOURS, at=(-0.040, 0, 0.026), b=0, pied=True)
    for i, c in enumerate(JETONS):
        y = (i - 2) * 0.080
        m.cyl(0.036, 0.284, Peinture(c, usure=0.1), at=(0.006, y, 0.030), seg=10, b=0)
        for k in range(6):
            m.tour([(0.0378, 0.0), (0.0378, 0.019)], CLAIR, at=(0.006, y, 0.043 + k * 0.046), seg=10, ouvert=True)
    m.tube([(-0.010, 0.085, 0.342), (0.0, 0.070, 0.385), (0.0, -0.070, 0.385), (-0.010, -0.085, 0.342)], 0.012, LAITON, pas=8, rond=5)


def mallette(m):
    """Mallette d'aluminium, 0,47 × 0,13 × 0,38 m, poignée comprise."""
    alu, alu2, jaune = Peinture(0xCBD2D8, brille=0.8, usure=0.4), Peinture(0x9AA3AB, brille=0.6, usure=0.4), Peinture(0xE9B33A, usure=0.2)
    with m.pose((0, 0, 0.384)):
        m.boite(0.125, 0.47, 0.33, alu, at=(0, 0, -0.216), b=0.018)
        m.boite(0.020, 0.476, 0.336, ACIER_SOMBRE, at=(0, 0, -0.216), b=0)
        for y in (-0.15, 0.0, 0.15):
            m.boite(0.133, 0.024, 0.30, alu2, at=(0, y, -0.216), b=0)
        for sy in (-1, 1):
            for z in (-0.068, -0.361):
                m.boite(0.136, 0.055, 0.045, FONTE, at=(0, 0.212 * sy, z), b=0.010)
            m.boite(0.030, 0.050, 0.052, jaune, at=(0.055, 0.120 * sy, -0.075), b=0.006)
            m.boite(0.026, 0.020, 0.050, PLASTIQUE_NOIR, at=(0, 0.070 * sy, -0.030), b=0)
        m.boite(0.030, 0.170, 0.030, PLASTIQUE_NOIR, at=(0, 0, -0.004), b=0.010)


