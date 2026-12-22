"""Grand vase décoratif de casino : socle noyer, panse en porcelaine bleu nuit et crème, anses laiton."""

from tripot.couleurs import BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture

TAILLE = (0.56, 0.56, 0.90)
TRIANGLES = 900


def construire(m):
    porcelaine = Peinture(0x243B52, brille=0.75, usure=0.15)
    bandeau = CREME
    laiton = LAITON

    # Socle bas en bois sombre (z = 0 à 0.085)
    m.cyl(0.215, 0.045, BOIS_SOMBRE, at=(0, 0, 0.000), seg=12, b=0)
    m.cyl(0.185, 0.042, BOIS_SOMBRE, at=(0, 0, 0.042), seg=12, b=0)
    m.cyl(0.165, 0.018, laiton, at=(0, 0, 0.080), seg=12, b=0)

    # Panse tournée balustre (rayon max 0.280 -> 0.56 × 0.56 exact ; seg=12 multiple de 4)
    m.tour(
        [
            (0, 0.095),
            (0.155, 0.095),
            (0.135, 0.160),
            (0.210, 0.290),
            (0.280, 0.470),
            (0.260, 0.610),
            (0.135, 0.720),
            (0.145, 0.825),
            (0.210, 0.885),
            (0.182, 0.898),
            (0.125, 0.835),
            (0, 0.810),
        ],
        porcelaine,
        seg=12,
    )

    # Bandeau décoratif crème cerclé de deux filets laiton autour de la panse
    m.tour([(0.278, 0.435), (0.282, 0.495), (0.274, 0.550)], bandeau, seg=12)
    m.cyl(0.278, 0.016, laiton, at=(0, 0, 0.422), seg=12, b=0)
    m.cyl(0.274, 0.016, laiton, at=(0, 0, 0.548), seg=12, b=0)
    m.cyl(0.148, 0.020, laiton, at=(0, 0, 0.715), seg=12, b=0)
    m.tore(0.196, 0.014, laiton, at=(0, 0, 0.886), seg=12, rond=4)

    # Deux anses galbées en laiton de part et d'autre du col
    for sy in (-1, 1):
        m.tube(
            [(0, 0.145 * sy, 0.815), (0, 0.245 * sy, 0.775), (0, 0.262 * sy, 0.650), (0, 0.220 * sy, 0.560)],
            0.015,
            laiton,
            pas=4,
            rond=5,
        )
