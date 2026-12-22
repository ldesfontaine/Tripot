"""Cône de chantier : socle carré, corps souple, deux bandes blanches."""

from tripot.couleurs import BLANC, CAOUTCHOUC, ORANGE

TAILLE = (0.44, 0.44, 0.70)
TRIANGLES = 400


def construire(m):
    m.boite(0.44, 0.44, 0.045, CAOUTCHOUC, b=0.014, pied=True)
    m.tour([(0, 0.035), (0.175, 0.035, 0.02), (0.158, 0.085), (0.034, 0.690, 0.012), (0, 0.700)], ORANGE, seg=16)
    r = lambda z: 0.158 - (z - 0.085) * 0.2045
    for a, b in ((0.235, 0.345), (0.445, 0.525)):
        m.tour([(r(a) + 0.004, a), (r(b) + 0.004, b)], BLANC, seg=16)
