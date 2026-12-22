"""Extincteur : bouteille rouge, étiquette, poignée, manomètre, flexible."""

from tripot.couleurs import ACIER, BLANC, CAOUTCHOUC, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (0.24, 0.24, 0.55)
TRIANGLES = 850


def construire(m):
    rouge = Peinture(0xC92F27, usure=0.3)
    m.tour([(0, 0), (0.111, 0, 0.010), (0.111, 0.030)], CAOUTCHOUC, at=(-0.014, 0, 0), seg=16)
    with m.pose((-0.014, 0, 0)):
        m.tour([(0, 0.02), (0.104, 0.02), (0.104, 0.330, 0.035), (0.055, 0.400, 0.020), (0.026, 0.425), (0, 0.425)], rouge, seg=16, lisse=60)
        m.tour([(0.1055, 0.125), (0.1055, 0.275)], BLANC, seg=16)
        m.tour([(0.1065, 0.215), (0.1065, 0.252)], Peinture(0xE9B33A, usure=0), seg=16)
        m.cyl(0.022, 0.050, ACIER, at=(0, 0, 0.418), seg=10, b=0.004)
        m.boite(0.115, 0.026, 0.018, PLASTIQUE_NOIR, at=(-0.030, 0, 0.482), rot=(0, 4, 0), b=0.005)
        m.boite(0.125, 0.028, 0.016, PLASTIQUE_NOIR, at=(-0.028, 0, 0.532), rot=(0, 14, 0), b=0.005)
        m.boite(0.020, 0.024, 0.075, PLASTIQUE_NOIR, at=(0.026, 0, 0.500), b=0.004)
        m.tore(0.013, 0.0035, Peinture(0xE9B33A), at=(0.0, 0.021, 0.508), rot=(90, 0, 0), seg=10, rond=4)
        m.cyl(0.017, 0.012, BLANC, at=(0.034, 0, 0.455), rot=(0, 90, 0), seg=10, b=0)
        # Le flexible retombe et se clipse sur le flanc.
        m.tube([(0.020, 0.012, 0.452), (0.070, 0.050, 0.468), (0.120, 0.078, 0.380), (0.114, 0.070, 0.245), (0.108, 0.062, 0.150)], lambda t: 0.011, CAOUTCHOUC, pas=7, rond=5)
        m.tour([(0, 0), (0.021, 0), (0.012, 0.075), (0, 0.075)], CAOUTCHOUC, at=(0.108, 0.062, 0.080), seg=6)
