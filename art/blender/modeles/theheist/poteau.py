"""Poteau à cordon de casino : socle lesté laiton, fût fin, boule sommitale et anneaux d'accroche."""

from tripot.couleurs import CAOUTCHOUC, LAITON
from tripot.forme import Peinture

TAILLE = (0.34, 0.34, 1.00)
TRIANGLES = 400


def construire(m):
    laiton = LAITON
    velours = Peinture(0x8C232A, usure=0.1)

    # Socle lesté en cloche et fût tourné (seg=12 multiple de 4 -> 0.34 × 0.34 exact)
    m.tour(
        [
            (0, 0.000),
            (0.170, 0.000),
            (0.170, 0.022),
            (0.155, 0.048),
            (0.068, 0.088),
            (0.032, 0.115),
            (0.028, 0.855),
            (0.046, 0.875),
            (0.024, 0.895),
            (0, 0.900),
        ],
        laiton,
        seg=12,
    )
    # Semelle anti-rayure noire en bord de socle
    m.cyl(0.171, 0.010, CAOUTCHOUC, at=(0, 0, 0.000), seg=12, b=0)
    # Boule sommitale (atteint exactement z = 1.000)
    m.boule(0.052, laiton, at=(0, 0, 0.948), seg=8)
    # Collerette d'accroche avec deux œillets latéraux (pour cordons) + court mousqueton velours décoratif
    m.cyl(0.052, 0.018, laiton, at=(0, 0, 0.870), seg=8, b=0)
    for sy in (-1, 1):
        m.boite(0.016, 0.042, 0.024, laiton, at=(0, 0.062 * sy, 0.879), b=0)
        m.cyl(0.014, 0.055, velours, at=(0, 0.080 * sy, 0.822), seg=6, b=0)
