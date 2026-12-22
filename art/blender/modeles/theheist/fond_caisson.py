"""Casino, plafond : un caisson de noyer, moulures crème et laiton, plafonnier d'opale. Le haut du module touche le plafond."""

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (5.6, 5.06, 0.33)
TRIANGLES = 220


def construire(m):
    m.sol = False
    noyer, fond = Peinture(0x4A3024, usure=0.15), Peinture(0x5E4030, usure=0)
    creme = Peinture(0xCBBBA0, usure=0)
    m.boite(5.06, 5.6, 0.04, fond, at=(0, 0, 0.32), b=0, pied=True, sans="x- x+ y- y+ z+")
    # Poutres croisées sur les bords : deux caissons voisins se partagent la leur.
    for s in (1, -1):
        m.boite(0.30, 5.6, 0.32, noyer, at=(2.38 * s, 0, 0), b=0, pied=True, sans="y- y+ z+")
        m.boite(4.46, 0.30, 0.32, noyer, at=(0, 2.65 * s, 0), b=0, pied=True, sans="x- x+ z+")
        m.boite(0.12, 5.0, 0.12, creme, at=(2.17 * s, 0, 0.20), b=0, pied=True, sans="y- y+ z+")
        m.boite(4.22, 0.12, 0.12, creme, at=(0, 2.44 * s, 0.20), b=0, pied=True, sans="x- x+ z+")
        m.boite(0.05, 3.9, 0.05, LAITON, at=(1.62 * s, 0, 0.28), b=0, pied=True, sans="y- y+ z+")
        m.boite(3.24, 0.05, 0.05, LAITON, at=(0, 1.93 * s, 0.28), b=0, pied=True, sans="x- x+ z+")
    m.tour([(0.30, 0.22), (0.36, 0.20), (0.46, 0.25), (0.52, 0.32)], LAITON, seg=12, lisse=50, ouvert=True)
    m.tour([(0, 0.15), (0.18, 0.17), (0.31, 0.24)], Peinture(0xFFDFA6, lueur=0.95, usure=0), seg=12, lisse=80, ouvert=True)
