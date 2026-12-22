"""Valise à roulettes de métro : coque rigide nervurée marine, coins renforcés et poignée télescopique."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, CAOUTCHOUC, FONTE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (0.50, 0.28, 0.70)
TRIANGLES = 400


def construire(m):
    coque = Peinture(0x324A6D, brille=0.3, usure=0.35)
    coque_nerv = Peinture(0x283C5A, brille=0.3, usure=0.3)

    # Quatre petites roulettes (rayon 0.026 -> posent à z = 0.000 exact)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.cyl(0.026, 0.024, CAOUTCHOUC, at=(0.090 * sx, 0.195 * sy, 0.026), rot=(0, 90, 0), seg=6, b=0)

    # Coque principale rigide biseautée (z = 0.048 à 0.630, largeur 0.490, profondeur 0.272)
    m.boite(0.268, 0.486, 0.580, coque, at=(0, 0, 0.048), b=0.028, pied=True)

    # Bande fermeture éclair périphérique
    m.boite(0.026, 0.492, 0.576, PLASTIQUE_NOIR, at=(0, 0, 0.050), b=0, pied=True)

    # Trois nervures horizontales de rigidité sur les deux faces (+X et -X, atteignent ±0.140 -> 0.28 exact)
    for z_n in (0.190, 0.340, 0.490):
        m.boite(0.280, 0.410, 0.028, coque_nerv, at=(0, 0, z_n), b=0)

    # Renforts d'angles sombres sur les 4 coins supérieurs et inférieurs (largeur exacte 0.50)
    for sy in (-1, 1):
        m.boite(0.240, 0.036, 0.070, FONTE, at=(0, 0.232 * sy, 0.052), b=0, pied=True)
        m.boite(0.240, 0.036, 0.070, FONTE, at=(0, 0.232 * sy, 0.555), b=0, pied=True)

    # Poignée latérale côté gauche (+Y) et poignée haute souple
    m.boite(0.046, 0.026, 0.135, PLASTIQUE_NOIR, at=(0, 0.237, 0.340), b=0)
    m.boite(0.042, 0.130, 0.032, PLASTIQUE_NOIR, at=(0.055, 0, 0.625), b=0, pied=True)

    # Poignée télescopique chromée légèrement sortie (atteint z = 0.700 exact)
    for sy in (-1, 1):
        m.boite(0.018, 0.018, 0.075, ACIER, at=(-0.060, 0.075 * sy, 0.615), b=0, pied=True)
    m.boite(0.032, 0.185, 0.028, ACIER_SOMBRE, at=(-0.060, 0, 0.672), b=0, pied=True)
