"""Casino, haut des murs : corniche crème à denticules, filet de laiton, frise de noyer. Origine au bas, contre le mur."""

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (5.6, 0.42, 0.80)
TRIANGLES = 220


def construire(m):
    m.sol = False
    creme, noyer = Peinture(0xDDD0B8, usure=0), Peinture(0x4A3024, usure=0.1)
    S = "x- y- y+"
    # Dos du module à x = -0,21.
    for z, h, p, c in ((0.0, 0.26, 0.07, noyer), (0.26, 0.05, 0.11, LAITON), (0.31, 0.15, 0.10, creme), (0.46, 0.14, 0.24, creme), (0.60, 0.20, 0.42, creme)):
        m.boite(p, 5.6, h, c, at=(-0.21 + p / 2, 0, z), b=0, pied=True, sans=S)
    for i in range(14):
        m.boite(0.10, 0.20, 0.13, creme, at=(-0.06, -2.6 + i * 0.4, 0.335), b=0, pied=True, sans="x- z+ z-")
