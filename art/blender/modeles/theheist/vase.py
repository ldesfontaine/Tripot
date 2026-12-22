"""Grand vase décoratif de casino : socle noyer, panse lisse 20 segments en porcelaine bleu nuit et anses laiton."""

from tripot.couleurs import BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture

TAILLE = (0.56, 0.56, 0.90)
TRIANGLES = 900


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

    # Deux anses galbées en laiton de part et d'autre du col
    for sy in (-1, 1):
        m.tube(
            [(0, 0.142 * sy, 0.815), (0, 0.242 * sy, 0.775), (0, 0.258 * sy, 0.650), (0, 0.215 * sy, 0.560)],
            0.015,
            laiton,
            pas=4,
            rond=6,
        )
