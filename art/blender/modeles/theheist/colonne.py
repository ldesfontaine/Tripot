"""Colonne de casino : socle noyer, fût cannelé en marbre chaud, bagues et chapiteau Art déco en laiton."""

import math

from tripot.couleurs import BOIS_SOMBRE, LAITON
from tripot.forme import Peinture

TAILLE = (0.80, 0.80, 3.20)
TRIANGLES = 900


def construire(m):
    marbre = Peinture(0xDDD1BC, usure=0.2)
    marbre_clair = Peinture(0xEAE0CE, usure=0.15)
    laiton = LAITON

    # Socle carré bas en bois sombre et marbre (emprise exacte 0.80 × 0.80, z = 0 à 0.42)
    m.boite(0.800, 0.800, 0.140, BOIS_SOMBRE, at=(0, 0, 0.000), b=0.014, pied=True)
    m.boite(0.700, 0.700, 0.120, marbre_clair, at=(0, 0, 0.138), b=0.014, pied=True)
    # Moulure tore de base + collerette laiton
    m.tour(
        [
            (0, 0.255),
            (0.370, 0.255),
            (0.370, 0.315),
            (0.320, 0.370),
            (0.295, 0.420),
            (0, 0.425),
        ],
        marbre,
        seg=12,
    )
    m.cyl(0.315, 0.036, laiton, at=(0, 0, 0.395), seg=12, b=0)

    # Fût cylindrique principal en marbre chaud (z = 0.42 à 2.74)
    m.cyl(0.285, 2.340, marbre, at=(0, 0, 0.415), r2=0.268, seg=12, b=0)
    # Huit nervures verticales (cannelures inversées / pilastres fins) pour un vrai relief
    for i in range(8):
        a = i * 45
        rad = math.radians(a)
        m.boite(0.034, 0.044, 2.260, marbre_clair, at=(0.278 * math.cos(rad), 0.278 * math.sin(rad), 1.580), rot=(0, 0, a), b=0)

    # Bague décorative intermédiaire et collerette haute en laiton
    m.cyl(0.300, 0.042, laiton, at=(0, 0, 1.560), seg=12, b=0)
    m.cyl(0.305, 0.048, laiton, at=(0, 0, 2.720), seg=12, b=0)

    # Chapiteau Art déco étagé (z = 2.75 à 3.20 exact, revient à 0.80 × 0.80)
    m.boite(0.640, 0.640, 0.120, marbre, at=(0, 0, 2.765), b=0.012, pied=True)
    m.boite(0.720, 0.720, 0.145, laiton, at=(0, 0, 2.880), b=0.012, pied=True)
    m.boite(0.800, 0.800, 0.180, marbre_clair, at=(0, 0, 3.020), b=0.016, pied=True)
