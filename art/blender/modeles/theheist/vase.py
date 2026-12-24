"""Grand vase décoratif de casino : socle noyer, porcelaine bleu nuit à côtes dorées, frise de losanges, anses de laiton."""

import math

from tripot.couleurs import BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture

TAILLE = (0.56, 0.56, 0.90)
TRIANGLES = 1100


def construire(m):
    porcelaine = Peinture(0x243B52, brille=0.75, usure=0.15)
    bandeau = CREME
    laiton = LAITON

    # Socle bas tourné en bois sombre (seg=20 multiple de 4 -> bien rond de près)
    m.tour([(0, 0.000), (0.215, 0.000), (0.208, 0.052), (0.178, 0.090), (0, 0.095)], BOIS_SOMBRE, seg=20, lisse=60)

    # Panse tournée balustre très lisse (seg=20, lisse=60 -> exact 0.56 × 0.56 × 0.90 avec le bandeau à 0.280)
    m.tour(
        [
            (0, 0.090),
            (0.158, 0.092),
            (0.136, 0.165),
            (0.215, 0.305),
            (0.270, 0.475),
            (0.252, 0.615),
            (0.136, 0.725),
            (0.146, 0.825),
            (0.212, 0.892),
            (0.184, 0.900),
            (0.128, 0.835),
            (0, 0.810),
        ],
        porcelaine,
        seg=20,
        lisse=60,
    )

    # Bandeau crème en relief franc (+1.0 cm sur la panse, atteint 0.280 exact -> 0.56 × 0.56) et liserés laiton
    m.tour([(0.276, 0.435), (0.280, 0.495), (0.272, 0.550)], bandeau, seg=20, lisse=60)
    m.tour([(0.274, 0.422), (0.277, 0.436)], laiton, seg=20, lisse=60)
    m.tour([(0.273, 0.549), (0.268, 0.564)], laiton, seg=20, lisse=60)
    m.tour([(0.206, 0.880), (0.218, 0.894), (0.186, 0.900)], laiton, seg=20, lisse=60)

    # Huit côtes dorées, du pied au bandeau, et un losange de laiton entre deux sur la frise.
    for i in range(8):
        a = math.tau * (i + 0.5) / 8
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.152 * c, 0.152 * s, 0.200), (0.220 * c, 0.220 * s, 0.305), (0.268 * c, 0.268 * s, 0.422)], lambda t: 0.004 + 0.004 * t, laiton, pas=2, rond=3)
        b = math.tau * i / 8
        with m.pose(at=(0.278 * math.cos(b), 0.278 * math.sin(b), 0.493), rot=(0, 0, math.degrees(b))):
            m.boite(0.004, 0.044, 0.044, laiton, rot=(45, 0, 0), b=0, sans="x-")

    # Deux anses galbées en laiton de part et d'autre du col
    for sy in (-1, 1):
        m.tube(
            [(0, 0.142 * sy, 0.815), (0, 0.242 * sy, 0.775), (0, 0.258 * sy, 0.650), (0, 0.215 * sy, 0.560)],
            0.015,
            laiton,
            pas=4,
            rond=6,
        )
