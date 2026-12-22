"""
Paravent de 2,40 × 2,10 × 0,12 m : trois feuilles en accordéon, pleines jusqu'au sol, qui cachent vraiment.
Origine : au sol, au milieu. L'étoffe est teintée par la couleur d'instance.
"""

import math

from tripot.couleurs import BOIS_SOMBRE, LAITON
from tripot.forme import Peinture

TAILLE = (2.40, 0.12, 2.10)
TRIANGLES = 1800
TOILE = Peinture(0xD9D4CA, teinte=1.0, usure=0.1)


def feuille(m):
    """0,80 m de large, centrée, de z = 0 à 2,10."""
    for y in (-0.375, 0.375):
        m.boite(0.050, 0.052, 2.04, BOIS_SOMBRE, at=(0, y, 0), b=0.010, pied=True)
    for z, h in ((0.035, 0.11), (0.66, 0.055), (1.96, 0.075)):
        m.boite(0.046, 0.70, h, BOIS_SOMBRE, at=(0, 0, z), b=0.008, pied=True)
    # Soubassement de bois plein, puis l'étoffe tendue.
    m.boite(0.024, 0.70, 0.52, BOIS_SOMBRE, at=(0, 0, 0.142), b=0, pied=True)
    m.boite(0.026, 0.70, 1.25, TOILE, at=(0, 0, 0.712), b=0, pied=True)
    for x in (0.017, -0.017):
        m.boite(0.008, 0.56, 0.38, BOIS_SOMBRE, at=(x, 0, 0.212), b=0.004, pied=True)
        # Un losange de laiton au milieu de l'étoffe.
        m.boite(0.006, 0.17, 0.17, LAITON, at=(x * 0.82, 0, 1.34), rot=(45, 0, 0), b=0)
        m.boite(0.008, 0.105, 0.105, TOILE, at=(x * 0.88, 0, 1.34), rot=(45, 0, 0), b=0)
    # Fronton arrondi.
    m.cyl(0.075, 0.040, BOIS_SOMBRE, at=(-0.020, 0, 2.025), rot=(0, 90, 0), seg=10, b=0)
    for y in (-0.375, 0.375):
        m.boite(0.050, 0.050, 0.060, LAITON, at=(0, y, 2.040), b=0.012, pied=True)


def construire(m):
    a = math.degrees(math.asin(0.052 / 0.80))  # le zigzag tient dans les 12 cm
    c = math.cos(math.radians(a))
    for k in (-1, 0, 1):
        with m.pose((0, k * 0.80 * c * 0.9995, 0), (0, 0, a if k == 0 else -a)):
            feuille(m)
    for k in (-0.5, 0.5):
        for z in (0.30, 1.05, 1.80):
            m.cyl(0.015, 0.10, LAITON, at=(0, k * 0.80 * c, z), seg=6, b=0)
