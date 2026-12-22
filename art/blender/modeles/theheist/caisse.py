"""Caisse de transport en planches, cornières et sangle."""

from tripot.couleurs import ACIER_SOMBRE, BOIS, BOIS_SOMBRE
from tripot.forme import Peinture

TAILLE = (0.80, 0.80, 0.70)
TRIANGLES = 900


def construire(m):
    fonds = [BOIS, Peinture(0xA37040, usure=0.45), Peinture(0xBC8954, usure=0.45), Peinture(0xA97746, usure=0.45)]
    m.boite(0.72, 0.72, 0.62, BOIS_SOMBRE, at=(0, 0, 0.035), b=0, pied=True)
    # Quatre planches par côté, jamais tout à fait pareilles.
    for face in range(4):
        with m.pose(rot=(0, 0, 90 * face)):
            for i in range(3):
                m.boite(0.022, 0.62, 0.195, fonds[(i * 3 + face) % 4], at=(0.366 + 0.003 * ((i + face) % 2), 0, 0.132 + i * 0.208), b=0.007)
            m.boite(0.095, 0.095, 0.700, BOIS, at=(0.3525, 0.3525, 0), b=0.010, pied=True)
            m.boite(0.008, 0.062, 0.075, ACIER_SOMBRE, at=(0.3985, 0.352, 0.600), b=0)
    for i in range(3):
        m.boite(0.236, 0.770, 0.026, fonds[(i + 1) % 4], at=(-0.248 + i * 0.248, 0, 0.670 + 0.003 * (i % 2)), b=0.007)
