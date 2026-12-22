"""Métro : collier d'acier autour d'un pilier, et quatre branches qui portent la voûte. Le pilier passe au milieu."""

from tripot.forme import Peinture

TAILLE = (2.1, 2.1, 1.75)
TRIANGLES = 160


def construire(m):
    m.sol = False
    acier = Peinture(0x4A5662, usure=0.1)
    m.boite(0.84, 0.84, 0.20, acier, b=0, pied=True)
    m.boite(0.90, 0.90, 0.16, acier, at=(0, 0, 0.42), b=0, pied=True)
    for a in range(4):
        with m.pose(rot=(0, 0, 90 * a + 45)):
            m.tube([(0.45, 0, 0.45), (0.72, 0, 0.85), (1.42, 0, 1.70)], lambda t: 0.10 - 0.03 * t, acier, pas=2, rond=4)
