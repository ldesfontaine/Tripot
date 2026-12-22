"""Rue, au-dessus des façades : ancien atelier bleu-gris, grandes verrières, toit de zinc bas et citerne."""

import math

from tripot.forme import Peinture
from tripot.lieux import souche

TAILLE = (8.0, 5.36, 8.3)
TRIANGLES = 900
OMBRE = 0.7


def construire(m):
    mur, claire = Peinture(0x8BA0A8, usure=0.1), Peinture(0xE4D8C4, usure=0.1)
    zinc, brique = Peinture(0x5C6773, usure=0.2), Peinture(0xA47555, usure=0.2)
    vitre, soir, fer = Peinture(0x4B6675, usure=0), Peinture(0xFFD48A, lueur=0.7, usure=0), Peinture(0x363A40, usure=0)
    m.boite(5.0, 8.0, 5.8, mur, at=(-0.225, 0, 0), b=0, pied=True, sans="z- z+")
    with m.pose((2.275, 0, 0)):
        for s in (1, -1):
            m.boite(0.14, 0.55, 5.8, brique, at=(0.05, 3.725 * s, 0), b=0, pied=True, sans="x- z- z+")
        m.boite(0.14, 0.45, 5.6, brique, at=(0.05, 0, 0), b=0, pied=True, sans="x- z- z+")
        m.boite(0.40, 8.0, 0.24, claire, at=(0.14, 0, 5.72), b=0, sans="x- y- y+")
        m.boite(0.18, 7.0, 0.16, claire, at=(0.06, 0, 2.78), b=0, sans="x- y- y+")
        # Verrières d'atelier, à petits carreaux.
        for i, y in enumerate((-1.85, 1.85)):
            for k, z in enumerate((0.45, 3.15)):
                m.boite(0.08, 2.75, 2.15, fer, at=(0.02, y, z + 1.075), b=0, sans="x-")
                m.boite(0.03, 2.55, 1.95, soir if (i, k) == (0, 1) else vitre, at=(0.065, y, z + 1.075), b=0, sans="x- y- y+ z- z+")
                for j in range(1, 4):
                    m.boite(0.03, 0.05, 1.95, fer, at=(0.085, y - 1.275 + j * 0.6375, z + 1.075), b=0, sans="x- z- z+")
                for j in range(1, 3):
                    m.boite(0.03, 2.55, 0.05, fer, at=(0.085, y, z + 0.10 + j * 0.65), b=0, sans="x- y- y+")
        # Poulie de chargement au milieu.
        m.boite(0.38, 0.14, 0.16, fer, at=(0.15, 0, 5.30), b=0, sans="x-")
    m.boite(5.1, 8.0, 0.75, zinc, at=(-0.20, 0, 5.80), b=0, pied=True, haut=(0.80, 0.96), sans="z-")
    # Lanterneau, citerne sur pieds, souche.
    m.boite(1.5, 3.2, 0.75, claire, at=(-0.3, -1.6, 6.50), b=0, pied=True, sans="z-")
    m.boite(1.7, 3.4, 0.35, vitre, at=(-0.3, -1.6, 7.25), b=0, pied=True, haut=(0.15, 0.94), sans="z-")
    m.tour([(0.75, 6.95), (0.75, 8.0), (0.0, 8.3)], Peinture(0x7A5A40, usure=0.1), at=(-0.4, 2.1, 0), seg=12, lisse=50, ouvert=True)
    for a in range(4):
        m.boite(0.09, 0.09, 0.6, fer, at=(-0.4 + 0.5 * math.cos(math.pi / 4 + a * math.pi / 2), 2.1 + 0.5 * math.sin(math.pi / 4 + a * math.pi / 2), 6.45), b=0, pied=True, sans="z- z+")
    souche(m, 1.2, 3.3, 6.45, 0.8, brique, 2, Peinture(0xB5643F, usure=0))
