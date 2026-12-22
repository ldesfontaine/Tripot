"""Façade de boutique variante 1 (pierre craie, soubassement ardoise, porte ouverte 1,60 m)."""

from tripot.couleurs import AMPOULE, BOIS_SOMBRE, CREME, FONTE, LAITON, VERRE
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    pierre = Peinture(0xE4D8C4, usure=0.25)
    pierre_claire = Peinture(0xEFE6D5, usure=0.2)
    ardoise = Peinture(0x4A4E54, usure=0.35)
    vitre = Peinture(0x364856, brille=0.85, usure=0.1)
    cadre = BOIS_SOMBRE

    # Porte centrale ouverte et traversable : y de -0.80 à +0.80 (largeur 1.60 m), z de 0 à 2.42 m.
    # Deux trumeaux latéraux (y de ±0.80 à ±2.00, largeur 1.20 m chacun)
    for s in (-1, 1):
        yc = 1.400 * s
        # Soubassement ardoise (z = 0 à 0.72)
        m.boite(0.460, 1.200, 0.720, ardoise, at=(-0.020, yc, 0.000), b=0.012, pied=True)
        # Corps mural pierre (z = 0.70 à 3.76)
        m.boite(0.420, 1.200, 3.060, pierre, at=(-0.030, yc, 0.700), b=0.010, pied=True)
        # Vitrine latérale encadrée sur la façade (+X)
        m.boite(0.065, 0.940, 1.620, cadre, at=(0.185, yc, 1.560), b=0.010)
        m.boite(0.030, 0.800, 1.460, vitre, at=(0.205, yc, 1.560), b=0.004)
        # Appui de vitrine mouluré en pierre claire
        m.boite(0.110, 1.020, 0.085, pierre_claire, at=(0.205, yc, 0.745), b=0.012)
        # Petit meneau horizontal haut de vitrine
        m.boite(0.055, 0.840, 0.045, cadre, at=(0.202, yc, 1.980), b=0.006)
        # Pilastre d'angle extérieur en pierre claire
        m.boite(0.095, 0.190, 3.720, pierre_claire, at=(0.188, 1.905 * s, 0.000), b=0.012, pied=True)
        # Piédroit mouluré encadrant la porte de 1.60 m (y = ±0.80 bord intérieur libre)
        m.boite(0.500, 0.110, 2.460, cadre, at=(-0.010, 0.855 * s, 0.000), b=0.010, pied=True)

    # Linteau et imposte au-dessus de la porte (z = 2.42 à 3.76, largeur 1.60 m)
    m.boite(0.420, 1.620, 1.340, pierre, at=(-0.030, 0, 2.420), b=0.010, pied=True)
    m.boite(0.500, 1.820, 0.130, cadre, at=(-0.010, 0, 2.420), b=0.010, pied=True)
    # Imposte vitrée + applique au-dessus de la porte
    m.boite(0.060, 1.460, 0.360, cadre, at=(0.185, 0, 2.750), b=0.008)
    m.boite(0.030, 1.340, 0.250, vitre, at=(0.202, 0, 2.750), b=0.004)
    m.cyl(0.065, 0.050, FONTE, at=(0.215, 0, 2.540), rot=(0, 90, 0), seg=10, b=0.008)
    m.boule(0.052, AMPOULE, at=(0.245, 0, 2.540), seg=10)

    # Bandeau d'enseigne de boutique avec filet laiton (z = 3.05 à 3.55)
    m.boite(0.090, 3.580, 0.460, ardoise, at=(0.210, 0, 3.300), b=0.012)
    for z in (3.085, 3.515):
        m.boite(0.035, 3.500, 0.026, LAITON, at=(0.252, 0, z), b=0.004)

    # Grande corniche haute moulurée (atteint x = +0.28 et z = 4.00)
    m.boite(0.520, 4.000, 0.110, pierre_claire, at=(0.000, 0, 3.740), b=0.014, pied=True)
    m.boite(0.560, 4.000, 0.160, pierre_claire, at=(0.000, 0, 3.840), b=0.018, pied=True)
    # Consoles sous la corniche
    for y in (-1.65, -0.82, 0.0, 0.82, 1.65):
        m.boite(0.110, 0.095, 0.150, pierre_claire, at=(0.210, y, 3.690), b=0.010)
