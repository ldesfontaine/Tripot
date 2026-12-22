"""Façade de boutique variante 3 (bleu-gris, devanture bois mouluré, fronton haut, porte ouverte 1,60 m)."""

from tripot.couleurs import AMPOULE, BOIS, BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    mur = Peinture(0x8BA0A8, usure=0.25)
    devanture = Peinture(0x355060, usure=0.35)
    bois = BOIS_SOMBRE
    pierre = CREME
    vitre = Peinture(0x2D3C48, brille=0.85, usure=0.1)

    # Porte centrale ouverte de 1.60 m (y de -0.80 à +0.80, z de 0 à 2.42 m)
    for s in (-1, 1):
        yc = 1.400 * s
        # Habillage bois peint de boutique en rez-de-chaussée (z = 0 à 2.86)
        m.boite(0.460, 1.200, 2.860, devanture, at=(-0.020, yc, 0.000), b=0.010, pied=True)
        # Panneau bas mouluré sous vitrine
        m.boite(0.045, 0.900, 0.540, bois, at=(0.205, yc, 0.360), b=0.008)
        m.boite(0.025, 0.760, 0.400, devanture, at=(0.222, yc, 0.360), b=0.006)
        # Grande vitrine haute avec filet laiton
        m.boite(0.060, 0.920, 1.720, bois, at=(0.195, yc, 1.660), b=0.008)
        m.boite(0.026, 0.800, 1.580, vitre, at=(0.215, yc, 1.660), b=0.004)
        m.boite(0.032, 0.840, 0.026, LAITON, at=(0.222, yc, 0.820), b=0.004)
        # Mur d'étage bleu-gris (z = 2.84 à 3.82)
        m.boite(0.420, 1.200, 0.980, mur, at=(-0.030, yc, 2.840), b=0.010, pied=True)
        # Encadrement bois de la porte 1.60 m
        m.boite(0.500, 0.115, 2.460, bois, at=(-0.010, 0.858 * s, 0.000), b=0.010, pied=True)
        # Petite fenêtre haute d'attique / œil-de-bœuf carré encadré de pierre
        m.boite(0.055, 0.640, 0.520, pierre, at=(0.185, yc, 3.360), b=0.008)
        m.boite(0.030, 0.500, 0.380, vitre, at=(0.202, yc, 3.360), b=0.004)

    # Linteau au-dessus de la porte (z = 2.42 à 3.82)
    m.boite(0.460, 1.620, 0.440, devanture, at=(-0.020, 0, 2.420), b=0.010, pied=True)
    m.boite(0.420, 1.620, 0.980, mur, at=(-0.030, 0, 2.840), b=0.010, pied=True)
    m.boite(0.500, 1.820, 0.110, bois, at=(-0.010, 0, 2.420), b=0.008, pied=True)

    # Corniche intermédiaire de devanture en bois sur toute la largeur (z = 2.76 à 2.94)
    m.boite(0.550, 4.000, 0.160, bois, at=(0.005, 0, 2.760), b=0.014, pied=True)
    m.boite(0.030, 3.860, 0.028, LAITON, at=(0.268, 0, 2.840), b=0.004)

    # Fronton / cartouche central haut et lanterne (atteint z = 4.00, x = +0.28)
    m.boite(0.500, 4.000, 0.140, pierre, at=(-0.010, 0, 3.740), b=0.014, pied=True)
    m.boite(0.520, 1.680, 0.240, pierre, at=(0.000, 0, 3.760), b=0.016, haut=(0.92, 0.82), pied=True)
    m.boite(0.055, 1.180, 0.380, devanture, at=(0.195, 0, 3.360), b=0.008)
    m.boite(0.030, 1.060, 0.260, BOIS, at=(0.218, 0, 3.360), b=0.005)
    # Deux appliques rondes de part et d'autre de la porte
    for s in (-1, 1):
        m.boule(0.055, AMPOULE, at=(0.248, 0.86 * s, 2.240), seg=8)
