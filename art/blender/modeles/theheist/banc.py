"""Banc public : lattes de bois, piètements en fonte, accoudoirs."""

from tripot.couleurs import BOIS, FONTE
from tripot.forme import Peinture

TAILLE = (1.60, 0.50, 0.80)
TRIANGLES = 900


def construire(m):
    lattes = [BOIS, Peinture(0xA37040, usure=0.45), Peinture(0xBC8954, usure=0.45)]
    for i in range(4):
        m.boite(0.082, 1.60, 0.030, lattes[i % 3], at=(0.180 - i * 0.098, 0, 0.432 - i * 0.006), rot=(0, 3, 0), b=0.008)
    for i in range(3):
        m.boite(0.028, 1.60, 0.082, lattes[(i + 1) % 3], at=(-0.170 - i * 0.026, 0, 0.552 + i * 0.101), rot=(0, -14, 0), b=0.008)
    for y in (-0.66, 0.66):
        # Pied avant, pied arrière qui monte en dossier, accoudoir roulé.
        m.tube([(0.225, y, 0.012), (0.205, y, 0.20), (0.195, y, 0.400), (0.205, y, 0.560), (0.120, y, 0.612), (-0.150, y, 0.600)], 0.021, FONTE, pas=7, rond=5)
        m.tube([(-0.228, y, 0.012), (-0.150, y, 0.220), (-0.150, y, 0.420), (-0.232, y, 0.785)], 0.021, FONTE, pas=4, rond=5)
        m.boite(0.400, 0.034, 0.030, FONTE, at=(0.020, y, 0.402), b=0.006)
        for x in (0.225, -0.225):
            m.cyl(0.034, 0.018, FONTE, at=(x * 0.96, y, 0), seg=8, b=0)
