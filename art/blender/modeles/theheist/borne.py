"""Borne d'incendie en fonte peinte : fût lisse 14 pans, embase fonte, raccords et bouchons ronds."""

from tripot.couleurs import ACIER_SOMBRE, FONTE, ROUGE
from tripot.forme import Peinture

TAILLE = (0.40, 0.40, 0.80)
TRIANGLES = 600


def construire(m):
    rouge_sombre = Peinture(0x9E2D24, usure=0.4)
    # Embase et fût principal tourné lisse à 14 pans (lisse=60)
    m.tour(
        [
            (0, 0.000),
            (0.194, 0.000),
            (0.194, 0.052),
            (0.132, 0.088),
            (0.128, 0.568),
            (0.165, 0.588),
            (0.165, 0.625),
            (0.128, 0.642),
            (0.098, 0.735),
            (0, 0.755),
        ],
        ROUGE,
        seg=14,
        lisse=60,
    )
    # Écrou de manœuvre au sommet (haut exact 0.800)
    m.cyl(0.036, 0.052, ACIER_SOMBRE, at=(0, 0, 0.748), seg=6, b=0)
    # Semelle de base fonte (14 pans)
    m.cyl(0.198, 0.022, FONTE, at=(0, 0, 0.000), seg=14, b=0)
    # Deux raccords de lance latéraux ronds (±0.200 en Y)
    for s in (-1, 1):
        m.cyl(0.048, 0.072, rouge_sombre, at=(0, 0.104 * s, 0.440), rot=(-90 * s, 0, 0), seg=8, b=0)
        m.cyl(0.055, 0.026, ACIER_SOMBRE, at=(0, 0.174 * s, 0.440), rot=(-90 * s, 0, 0), seg=8, b=0)
    # Gros raccord frontal rond (+X) et bouchon arrière rond (-X) -> profondeur exacte 0.40
    m.cyl(0.064, 0.068, rouge_sombre, at=(0.104, 0, 0.415), rot=(0, 90, 0), seg=8, b=0)
    m.cyl(0.070, 0.028, ACIER_SOMBRE, at=(0.172, 0, 0.415), rot=(0, 90, 0), seg=8, b=0)
    m.cyl(0.044, 0.068, rouge_sombre, at=(-0.108, 0, 0.440), rot=(0, -90, 0), seg=8, b=0)
    m.cyl(0.050, 0.024, ACIER_SOMBRE, at=(-0.176, 0, 0.440), rot=(0, -90, 0), seg=8, b=0)
    # Nervures verticales croisées pour casser la silhouette du fût
    for a in (45, 135):
        m.boite(0.268, 0.020, 0.370, rouge_sombre, at=(0, 0, 0.340), rot=(0, 0, a), b=0)
