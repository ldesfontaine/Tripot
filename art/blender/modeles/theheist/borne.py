"""Borne d'incendie en fonte peinte : embase boulonnée, corps octogonal nervuré, raccords et chapeau."""

import math

from tripot.couleurs import ACIER_SOMBRE, FONTE, ROUGE
from tripot.forme import Peinture

TAILLE = (0.40, 0.40, 0.80)
TRIANGLES = 400


def construire(m):
    rouge_sombre = Peinture(0x9E2D24, usure=0.4)
    # Corps tourné octogonal (seg=8, profil propre et tendu)
    m.tour(
        [
            (0, 0.000),
            (0.192, 0.000),
            (0.192, 0.055),
            (0.132, 0.085),
            (0.128, 0.565),
            (0.162, 0.590),
            (0.162, 0.625),
            (0.128, 0.640),
            (0.095, 0.735),
            (0, 0.752),
        ],
        ROUGE,
        seg=8,
    )
    # Écrou de manœuvre au sommet (haut exact 0.800)
    m.cyl(0.036, 0.052, ACIER_SOMBRE, at=(0, 0, 0.748), seg=6, b=0)
    # Embase contrastée en fonte
    m.boite(0.360, 0.360, 0.028, FONTE, at=(0, 0, 0.000), b=0, pied=True)
    # Deux raccords de lance latéraux (±0.200 en Y)
    for s in (-1, 1):
        m.cyl(0.050, 0.072, rouge_sombre, at=(0, 0.104 * s, 0.440), rot=(-90 * s, 0, 0), seg=6, b=0)
        m.cyl(0.056, 0.026, ACIER_SOMBRE, at=(0, 0.174 * s, 0.440), rot=(-90 * s, 0, 0), seg=6, b=0)
    # Gros raccord frontal (+X) et bride arrière (-X) -> profondeur exacte 0.40
    m.cyl(0.066, 0.068, rouge_sombre, at=(0.104, 0, 0.415), rot=(0, 90, 0), seg=6, b=0)
    m.cyl(0.072, 0.028, ACIER_SOMBRE, at=(0.172, 0, 0.415), rot=(0, 90, 0), seg=6, b=0)
    m.boite(0.082, 0.086, 0.086, ACIER_SOMBRE, at=(-0.159, 0, 0.440), b=0)
    # Quatre nervures verticales (2 boîtes croisées = 24 tri au lieu de 48)
    for a in (45, 135):
        m.boite(0.270, 0.022, 0.370, rouge_sombre, at=(0, 0, 0.340), rot=(0, 0, a), b=0)
