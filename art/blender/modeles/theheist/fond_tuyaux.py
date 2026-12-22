"""Métro, couloir technique : tuyaux peints, gaine, colliers, vanne, lampe grillagée. Dos contre le mur."""

from tripot.forme import Peinture

TAILLE = (5.48, 0.42, 0.92)
TRIANGLES = 520


def construire(m):
    m.sol = False
    X = -0.21
    acier = Peinture(0x5F706A, usure=0.1)
    for z, r, c in ((0.18, 0.085, 0xB9C3C8), (0.42, 0.115, 0x5F7F8C), (0.66, 0.060, 0xC2543C)):
        m.tour([(r, -2.74), (r, 2.74)], Peinture(c, usure=0), at=(X + 0.06 + r + 0.03, 0, z), rot=(90, 0, 0), seg=8, lisse=70, ouvert=True)
        for y in (-1.8, 0.0, 1.8):
            m.tour([(r + 0.025, -0.05), (r + 0.025, 0.05)], acier, at=(X + 0.06 + r + 0.03, y, z), rot=(90, 0, 0), seg=8, lisse=70, ouvert=True)
    for y in (-1.8, 0.0, 1.8):
        m.boite(0.05, 0.09, 0.86, acier, at=(X + 0.025, y, 0.44), b=0, sans="x-")
    m.boite(0.16, 5.48, 0.12, Peinture(0x3C4650, usure=0), at=(X + 0.08, 0, 0.86), b=0, sans="x- y- y+")
    # Vanne et son volant.
    m.boite(0.20, 0.20, 0.24, acier, at=(X + 0.205, -0.9, 0.42), b=0.02)
    m.tore(0.11, 0.016, Peinture(0xC2543C, usure=0), at=(X + 0.395, -0.9, 0.42), rot=(0, 90, 0), seg=10, rond=4)
    m.boite(0.10, 0.03, 0.03, acier, at=(X + 0.35, -0.9, 0.42), b=0, sans="x-")
    # Lampe de service.
    m.boite(0.05, 0.16, 0.30, acier, at=(X + 0.30, 0.95, 0.42), b=0)
    m.tour([(0.055, -0.11), (0.065, 0.0), (0.055, 0.11), (0, 0.12)], Peinture(0xFFD08A, lueur=2.0, usure=0), at=(X + 0.355, 0.95, 0.42), seg=8, lisse=60)
