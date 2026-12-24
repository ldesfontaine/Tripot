"""Chaise de casino : noyer sculpté, dossier en médaillon, velours cramoisi clouté, sabots de laiton."""

import math

from tripot.couleurs import BOIS_SOMBRE, LAITON
from tripot.forme import Peinture

TAILLE = (0.50, 0.50, 0.95)
TRIANGLES = 900


def construire(m):
    bois = BOIS_SOMBRE
    velours = Peinture(0x8C232A, usure=0.1)

    # Pieds avant tournés, pieds arrière en sabre ; tous finissent dans un sabot de laiton.
    for sy in (-1, 1):
        m.tour([(0.016, 0.045), (0.025, 0.300), (0.017, 0.330), (0.030, 0.350), (0.030, 0.410)], bois, at=(0.220, 0.220 * sy, 0), seg=6, lisse=50)
        m.cyl(0.0225, 0.050, LAITON, at=(0.220, 0.220 * sy, 0), r2=0.0235, seg=6, b=0)
        m.tube([(-0.228, 0.220 * sy, 0.0), (-0.205, 0.205 * sy, 0.200), (-0.190, 0.200 * sy, 0.440)], lambda t: 0.021 + 0.006 * t, bois, pas=2, rond=5)

    # Ceinture moulurée, un filet de laiton, une assise bombée.
    m.boite(0.455, 0.470, 0.060, bois, at=(0.002, 0, 0.398), b=0.012, pied=True)
    m.boite(0.466, 0.480, 0.012, LAITON, at=(0.002, 0, 0.462), b=0)
    m.boite(0.440, 0.455, 0.066, velours, at=(0.006, 0, 0.464), b=0.026, bombe=0.012, pied=True)
    m.boite(0.020, 0.500, 0.016, bois, at=(0.240, 0, 0.440), b=0)

    # Dossier : deux montants cintrés portent un médaillon ovale, creusé d'un coussin à bouton.
    for sy in (-1, 1):
        m.tube([(-0.192, 0.196 * sy, 0.430), (-0.200, 0.178 * sy, 0.520), (-0.206, 0.120 * sy, 0.600)], 0.019, bois, pas=2, rond=5)
    with m.pose(at=(-0.217, 0, 0.744), rot=(0, 84, 0)):
        m.tore(0.176, 0.022, bois, seg=16, rond=5, ech=(1.0, 1.10, 1.0))
        m.boule(0.156, velours, ech=(1.0, 1.10, 0.19), seg=12)
        m.boule(0.012, LAITON, at=(0, 0, 0.030), ech=(1, 1, 0.6), seg=6)
    # Palmette de laiton au sommet.
    for i in range(-1, 2):
        a = i * 0.6
        m.boite(0.014, 0.018, 0.044 - 0.006 * abs(i), LAITON, at=(-0.222, 0.030 * math.sin(a), 0.926), rot=(math.degrees(-a), 0, 0), b=0)
