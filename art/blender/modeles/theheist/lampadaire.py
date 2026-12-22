"""Lampadaire de rue en fonte : embase moulurée, fût fuselé, collerette et lanterne hexagonale."""

import math

from tripot.couleurs import AMPOULE, FONTE, LAITON
from tripot.forme import Peinture

TAILLE = (0.56, 0.56, 3.60)
TRIANGLES = 900


def construire(m):
    fonte = FONTE
    fonte_claire = Peinture(0x4D5259, brille=0.25, usure=0.45)

    # Embase et fût tournés (seg=10, congés ciblés -> propre et léger)
    m.tour(
        [
            (0, 0.000),
            (0.280, 0.000),
            (0.270, 0.095, 0.015),
            (0.205, 0.175),
            (0.165, 0.560),
            (0.182, 0.610),
            (0.125, 0.680),
            (0.090, 0.860),
            (0.060, 2.660),
            (0.115, 2.715),
            (0.115, 2.775),
            (0.078, 2.830),
            (0, 2.840),
        ],
        fonte,
        seg=12,
    )

    for i in range(4):
        a = i * 90
        rad = math.radians(a)
        m.boite(0.150, 0.028, 0.145, fonte_claire, at=(0.115 * math.cos(rad), 0.115 * math.sin(rad), 2.875), rot=(0, -32, a), b=0)

    m.cyl(0.155, 0.055, fonte, at=(0, 0, 2.830), seg=6, b=0)
    m.cyl(0.130, 0.440, AMPOULE, at=(0, 0, 2.880), r2=0.195, seg=6, b=0)

    for i in range(6):
        a = i * 60 + 30
        rad = math.radians(a)
        m.boite(0.024, 0.024, 0.475, fonte, at=(0.175 * math.cos(rad), 0.175 * math.sin(rad), 3.105), rot=(0, 9, a), b=0)

    m.tour(
        [
            (0, 3.310),
            (0.255, 3.315),
            (0.245, 3.360),
            (0.165, 3.455),
            (0.060, 3.515),
            (0.024, 3.560),
            (0, 3.600),
        ],
        fonte,
        seg=6,
    )
    m.cyl(0.122, 0.026, LAITON, at=(0, 0, 2.735), seg=10, b=0)
