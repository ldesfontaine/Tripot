"""
Jeton de casino que le voleur lance, 6 cm. Origine : au sol, au milieu, posé à plat.
"""

import math

from tripot.couleurs import BLANC, LAITON, ROUGE

TAILLE = (0.06, 0.06, 0.012)
TRIANGLES = 400


def construire(m):
    m.cyl(0.030, 0.012, ROUGE, seg=24, b=0)
    for i in range(6):
        a = math.tau * i / 6
        m.boite(0.0075, 0.008, 0.0122, BLANC, at=(0.0256 * math.cos(a), 0.0256 * math.sin(a), 0.006), rot=(0, 0, math.degrees(a)), b=0)
    # Pastille dorée sur les deux faces.
    m.cyl(0.015, 0.0124, LAITON, at=(0, 0, -0.0002), seg=12, b=0)
