"""Arbre du square, derrière le mur : grosse tête ronde, deux verts."""

from tripot.forme import Peinture

TAILLE = (6.07, 5.85, 9.6)
TRIANGLES = 520
OMBRE = 2.0


def construire(m):
    ecorce = Peinture(0x6B5442, usure=0)
    m.tube([(0, 0, 0.02), (0.1, 0.05, 2.4), (0.0, 0.2, 4.6)], lambda t: 0.34 - 0.14 * t, ecorce, pas=3, rond=6)
    m.tube([(0.05, 0.1, 2.9), (0.5, -0.9, 4.6)], 0.13, ecorce, pas=1, rond=5)
    verts = [Peinture(0x5E7C4E, usure=0, bas=0x47633F), Peinture(0x7C9456, usure=0, bas=0x587445)]
    m.argile([("e", (0.1, 0.5, 6.4), (2.3, 2.2, 2.1)), ("e", (-0.6, -1.2, 5.7), (1.9, 1.8, 1.6)), ("e", (0.3, 0.2, 8.0), (1.7, 1.7, 1.55))], verts[0], k=0.35, pas=0.22, triangles=240)
    m.argile([("e", (1.3, 1.6, 5.7), (1.6, 1.45, 1.35)), ("e", (1.2, -1.2, 6.9), (1.5, 1.45, 1.35)), ("e", (-1.5, 0.9, 7.0), (1.4, 1.4, 1.3))], verts[1], k=0.2, pas=0.2, triangles=220)
