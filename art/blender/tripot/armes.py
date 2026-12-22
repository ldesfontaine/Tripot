"""Tenir et dessiner les armes jouets. Repère d'une arme : x vers la bouche, z vers le haut, origine au milieu du poing droit."""

from contextlib import contextmanager

from .forme import Modele, Peinture
from .squelette import POING, ZERO

COQUE = Peinture(0xE4DFD3, usure=0.3)
NOIR = Peinture(0x2B2E35, usure=0.45, brille=0.3)
GRIS = Peinture(0x6B7480, usure=0.4, brille=0.4)
ORANGE = Peinture(0xF07A2E, usure=0.25)


@contextmanager
def en_main(q=0):
    """Un Modele dont le repère courant est celui de l'arme, tenue dans la main droite."""
    m = Modele(q, ombre=0.2, sol=False)
    with m.lie("main_d"), m.pose(tuple(round(v, 4) for v in ZERO["main_d"] + POING["d"]), (0, 90, 0)):
        yield m


def crosse(m, p, h=0.115, a=14):
    m.boite(0.044, 0.036, h, p, at=(-0.004, 0, -0.010), rot=(0, a, 0), b=0.010)
