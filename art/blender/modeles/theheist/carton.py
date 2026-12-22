"""Carton de livraison : rabats entrouverts, ruban adhésif, étiquette."""

from tripot.couleurs import BLANC, CARTON, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (0.50, 0.40, 0.40)
TRIANGLES = 400


def construire(m):
    ruban = Peinture(0xB98A4E, usure=0)
    m.boite(0.390, 0.490, 0.385, CARTON, b=0.008, pied=True)
    # Deux rabats qui ne ferment plus tout à fait.
    m.boite(0.198, 0.494, 0.006, Peinture(0xCFA678, usure=0.3), at=(0.0985, 0, 0.3905), rot=(0, 1.8, 0), b=0)
    m.boite(0.198, 0.494, 0.006, CARTON, at=(-0.0985, 0, 0.3905), rot=(0, -1.2, 0), b=0)
    m.boite(0.055, 0.498, 0.004, ruban, at=(0, 0, 0.3965), b=0)
    for s in (1, -1):
        m.boite(0.055, 0.004, 0.110, ruban, at=(0, 0.2465 * s, 0.335), b=0)
    m.boite(0.004, 0.150, 0.100, BLANC, at=(0.196, 0.120, 0.250), b=0)
    for i, l in enumerate((0.110, 0.080, 0.110)):
        m.boite(0.003, l, 0.012, PLASTIQUE_NOIR, at=(0.1985, 0.120 + (l - 0.110) / 2, 0.276 - i * 0.024), b=0)
    # Flèches « haut ».
    for y in (-0.150, -0.085):
        m.boite(0.003, 0.012, 0.050, PLASTIQUE_NOIR, at=(0.1965, y, 0.105), b=0)
        m.plaque([(-0.022, 0), (0.022, 0), (0, 0.030)], 0.003, PLASTIQUE_NOIR, at=(0.195, y, 0.128), rot=(90, 0, 90), b=0)
    # Poignées découpées.
    for s in (1, -1):
        m.boite(0.090, 0.004, 0.030, Peinture(0x5A4330, usure=0), at=(0, 0.2445 * s, 0.215), b=0)
