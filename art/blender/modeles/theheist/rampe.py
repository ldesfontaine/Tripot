"""Rampe d'escalier de casino : socle marbre, pilastres noyer, main courante et balustres Art déco en laiton."""

from tripot.couleurs import BOIS_SOMBRE, FONTE, LAITON
from tripot.forme import Modele, Peinture

TAILLE = (2.40, 0.24, 1.00)
TRIANGLES = 900


def noeuds():
    """La même balustrade deux fois : `rampe`, et `rampe_basse` sans biseau, pour le cran bas."""
    out = {}
    for nom, fin in (("rampe", True), ("rampe_basse", False)):
        out[nom] = m = Modele(ombre=0.45)
        construire(m, fin)
    return out


def construire(m, fin=True):
    k_ = 1 if fin else 0  # part des biseaux
    marbre = Peinture(0xDDD1BC, usure=0.2)
    bois = BOIS_SOMBRE
    laiton = LAITON

    # Longueur le long de Y Blender (X jeu, -1.20 à +1.20) ; épaisseur X Blender (-0.12 à +0.12)

    # Plinthe basse continue en marbre (z = 0 à 0.095)
    m.boite(0.220, 2.400, 0.095, marbre, at=(0, 0, 0.000), b=0.010 * k_, pied=True)
    m.boite(0.150, 2.260, 0.028, FONTE, at=(0, 0, 0.092), b=0, pied=True)

    # Deux poteaux d'extrémité massifs en bois noyer et chapiteaux laiton (atteignent ±1.200 et z = 1.000)
    for sy in (-1, 1):
        yc = 1.110 * sy
        m.boite(0.240, 0.180, 0.140, bois, at=(0, yc, 0.000), b=0.010 * k_, pied=True)
        m.boite(0.180, 0.160, 0.780, bois, at=(0, yc, 0.135), b=0.010 * k_, pied=True)
        m.boite(0.210, 0.180, 0.052, laiton, at=(0, yc, 0.905), b=0.006 * k_, pied=True)
        m.boule(0.052, laiton, at=(0, yc, 0.948), ech=(1.0, 1.0, 1.0), seg=8 if fin else 6)

    # Main courante profilée en bois noyer + lisse laiton en dessous (z = 0.85 à 0.935)
    m.boite(0.130, 2.120, 0.068, bois, at=(0, 0, 0.862), b=0.014 * k_, pied=True)
    m.boite(0.072, 2.100, 0.024, laiton, at=(0, 0, 0.838), b=0, pied=True)
    # Lisse intermédiaire haute et basse
    m.boite(0.044, 2.080, 0.022, FONTE, at=(0, 0, 0.755), b=0)
    m.boite(0.044, 2.080, 0.022, FONTE, at=(0, 0, 0.215), b=0)

    # Neuf barreaux verticaux Art déco + trois losanges centraux en laiton
    for k in range(9):
        yb = -0.880 + k * 0.220
        m.boite(0.030, 0.030, 0.730, FONTE if k % 2 else laiton, at=(0, yb, 0.115), b=0, pied=True)
    for y_d in (-0.660, 0.0, 0.660):
        m.boite(0.026, 0.140, 0.140, laiton, at=(0, y_d, 0.485), rot=(45, 0, 0), b=0)
        m.boite(0.032, 0.080, 0.080, FONTE, at=(0, y_d, 0.485), rot=(45, 0, 0), b=0)
