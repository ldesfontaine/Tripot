"""Casino : nez de la mezzanine, vu de la grande salle. Moulure crème, filets de laiton, feston de bois."""

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (5.5, 0.14, 0.62)
TRIANGLES = 160


def construire(m):
    m.sol = False
    creme, noyer = Peinture(0xDDD0B8, usure=0), Peinture(0x4A3024, usure=0.1)
    S = "x- y- y+"
    for z, h, p, c in ((0.0, 0.06, 0.06, LAITON), (0.06, 0.30, 0.08, noyer), (0.36, 0.05, 0.12, LAITON), (0.41, 0.21, 0.14, creme)):
        m.boite(p, 5.5, h, c, at=(-0.07 + p / 2, 0, z), b=0, pied=True, sans=S)
    for i in range(5):
        m.boite(0.03, 0.72, 0.17, creme, at=(0.02, -2.2 + i * 1.1, 0.125), b=0, pied=True, sans="x-")
        m.boite(0.02, 0.10, 0.10, LAITON, at=(0.04, -2.2 + i * 1.1, 0.21), rot=(45, 0, 0), b=0, sans="x-")
