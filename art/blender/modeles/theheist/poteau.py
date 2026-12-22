"""Poteau à cordon de casino : socle lesté, fût et grosse boule sommitale en 16 segments lisses, cordons velours."""

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (0.34, 0.34, 1.00)
TRIANGLES = 400


def construire(m):
    laiton = LAITON
    velours = Peinture(0x8C232A, usure=0.1)

    # Profil tourné continu à 16 pans lisses : socle cloche, fût, collerette et grosse boule sommitale (r = 0.068)
    m.tour(
        [
            (0, 0.000),
            (0.170, 0.000),
            (0.168, 0.032),
            (0.068, 0.088),
            (0.030, 0.125),
            (0.030, 0.835),
            (0.058, 0.855),
            (0.028, 0.876),
            (0.062, 0.908),
            (0.068, 0.946),
            (0.048, 0.982),
            (0, 1.000),
        ],
        laiton,
        seg=16,
        lisse=65,
    )
    # Deux mousquetons laiton + bouts de cordon velours bien visibles retombant de chaque côté
    for sy in (-1, 1):
        m.boite(0.022, 0.046, 0.030, laiton, at=(0, 0.072 * sy, 0.855), b=0)
        m.cyl(0.022, 0.095, velours, at=(0, 0.096 * sy, 0.770), rot=(-18 * sy, 0, 0), seg=6, b=0)
