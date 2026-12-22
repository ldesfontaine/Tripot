"""Grand lustre Art déco de casino : double couronne laiton et globes chauds (pointe basse à z = 0)."""

import math

from tripot.couleurs import AMPOULE, FONTE, LAITON
from tripot.forme import Peinture

TAILLE = (1.80, 1.80, 1.40)
TRIANGLES = 1800


def construire(m):
    laiton = LAITON
    bronze = Peinture(0x785D32, brille=0.6, usure=0.4)

    # Colonne centrale et pointe basse (z = 0.000 à 1.400 exact, rosace plafond en haut)
    m.tour(
        [
            (0, 0.000),
            (0.028, 0.055),
            (0.095, 0.140),
            (0.135, 0.215),
            (0.068, 0.295),
            (0.048, 0.940),
            (0.095, 0.990),
            (0.048, 1.050),
            (0.048, 1.320),
            (0.220, 1.355),
            (0.220, 1.400),
            (0, 1.400),
        ],
        laiton,
        seg=12,
    )

    # Couronne inférieure large (r = 0.84, globes jusqu'à r = 0.90 -> 1.80 × 1.80 exact !)
    m.tore(0.810, 0.028, laiton, at=(0, 0, 0.340), seg=16, rond=4)
    m.tore(0.810, 0.016, bronze, at=(0, 0, 0.415), seg=16, rond=4)
    # Huit bras radiaux + 8 globes lumineux chauds sur la couronne basse
    for i in range(8):
        a = i * 45
        rad = math.radians(a)
        m.boite(0.760, 0.024, 0.026, bronze, at=(0.430 * math.cos(rad), 0.430 * math.sin(rad), 0.340), rot=(0, 0, a), b=0)
        gx, gy = 0.818 * math.cos(rad), 0.818 * math.sin(rad)
        m.cyl(0.062, 0.055, laiton, at=(gx, gy, 0.355), r2=0.075, seg=6, b=0)
        m.boule(0.082, AMPOULE, at=(gx, gy, 0.485), seg=8)
        # Tirant oblique reliant la couronne basse (r=0.80, z=0.41) au collier central (r=0.08, z=0.98)
        m.boite(0.880, 0.016, 0.016, laiton, at=(0.440 * math.cos(rad), 0.440 * math.sin(rad), 0.695), rot=(0, 38, a), b=0)

    # Couronne supérieure plus resserrée (r = 0.50, 4 bras + 4 globes lumineux)
    m.tore(0.500, 0.022, laiton, at=(0, 0, 0.780), seg=12, rond=4)
    for i in range(4):
        a = i * 90 + 45
        rad = math.radians(a)
        m.boite(0.460, 0.022, 0.022, bronze, at=(0.265 * math.cos(rad), 0.265 * math.sin(rad), 0.780), rot=(0, 0, a), b=0)
        gx, gy = 0.500 * math.cos(rad), 0.500 * math.sin(rad)
        m.cyl(0.052, 0.048, laiton, at=(gx, gy, 0.792), r2=0.064, seg=6, b=0)
        m.boule(0.072, AMPOULE, at=(gx, gy, 0.900), seg=6)

    # Anneau de finition sombre juste sous la rosace (évite toute coplanarité à z = 1.400)
    m.cyl(0.240, 0.022, FONTE, at=(0, 0, 1.368), seg=12, b=0)
