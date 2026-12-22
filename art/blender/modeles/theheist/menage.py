"""Chariot de ménage : allongé sur X jeu (Y Blender), seau essoreur jaune, balai-serpillière, sac et étagères."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, BLEU, CAOUTCHOUC, FONTE, JAUNE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (0.90, 0.50, 1.00)
TRIANGLES = 900


def construire(m):
    chassis = Peinture(0x5E6870, usure=0.35)
    seau = Peinture(0xE0B432, usure=0.25)
    seau_sombre = Peinture(0xC29622, usure=0.3)
    sac = Peinture(0x2D5378, usure=0.2)
    bouteille = Peinture(0x499E68, usure=0.2)

    # Axes : longueur = Y Blender (X jeu, -0.45 à +0.45) ; largeur = X Blender (Z jeu, -0.25 à +0.25)

    # Deux grosses roues arrière (-Y, rayon 0.085 -> posent à z = 0) et deux petites roulettes avant (+Y, rayon 0.045)
    for sx in (-1, 1):
        with m.pose(at=(0.222 * sx, -0.320, 0.085), rot=(0, 90, 0)):
            m.cyl(0.085, 0.036, CAOUTCHOUC, at=(0, 0, -0.018), seg=10, b=0)
            m.cyl(0.044, 0.040, ACIER, at=(0, 0, -0.020), seg=8, b=0)
        with m.pose(at=(0.185 * sx, 0.340, 0.045), rot=(0, 90, 0)):
            m.cyl(0.045, 0.028, CAOUTCHOUC, at=(0, 0, -0.014), seg=8, b=0)

    # Plateau de base roulant (x = ±0.240, y = -0.440 à +0.440, z = 0.09 à 0.14)
    m.boite(0.470, 0.870, 0.052, chassis, at=(0, 0, 0.090), b=0.010, pied=True)
    # Pare-chocs latéraux en caoutchouc (largeur exacte 0.50 -> ±0.250)
    for sx in (-1, 1):
        m.boite(0.024, 0.780, 0.034, PLASTIQUE_NOIR, at=(0.238 * sx, 0, 0.116), b=0)

    # Partie avant (+Y) : grand seau jaune à presse-essoreur
    m.boite(0.350, 0.360, 0.310, seau, at=(0, 0.215, 0.140), b=0.016, haut=(1.10, 1.08), pied=True)
    # Presse d'essorage sur le dessus du seau + levier métallique bien solidaire
    m.boite(0.240, 0.180, 0.145, seau_sombre, at=(0, 0.145, 0.445), b=0.010, pied=True)
    with m.pose(at=(0.132, 0.145, 0.500), rot=(18, 0, 0)):
        m.boite(0.020, 0.020, 0.210, ACIER, at=(0, 0, 0.000), b=0, pied=True)
        m.cyl(0.018, 0.085, PLASTIQUE_NOIR, at=(0, 0, 0.195), seg=6, b=0)
    # Manche de balai-serpillière coaxial planté dans le seau (atteint z = 1.000 exact)
    with m.pose(at=(-0.060, 0.255, 0.260), rot=(6, -5, 0)):
        m.cyl(0.015, 0.680, ACIER, at=(0, 0, 0.000), seg=6, b=0)
        m.cyl(0.020, 0.090, seau, at=(0, 0, 0.655), seg=6, b=0)

    # Partie centrale/arrière (-Y) : montant d'étagères + 2 plateaux de produits + sac poubelle arrière
    for sx in (-1, 1):
        for y_m in (-0.300, -0.020):
            m.boite(0.032, 0.032, 0.740, ACIER_SOMBRE, at=(0.195 * sx, y_m, 0.140), b=0, pied=True)
    for z_e in (0.440, 0.785):
        m.boite(0.420, 0.340, 0.044, chassis, at=(0, -0.160, z_e), b=0.008, pied=True)
    # Poignée de poussée arrière (atteint y = -0.450, z = 0.89)
    for sx in (-1, 1):
        m.boite(0.026, 0.155, 0.026, FONTE, at=(0.195 * sx, -0.372, 0.865), b=0)
    m.cyl(0.018, 0.420, PLASTIQUE_NOIR, at=(-0.210, -0.432, 0.875), rot=(0, 90, 0), seg=8, b=0)

    # Sac poubelle bleu suspendu sous la poignée arrière (atteint y = -0.448)
    m.boite(0.320, 0.175, 0.540, sac, at=(0, -0.358, 0.200), b=0.022, pied=True)
    # Flacons de nettoyage et rouleaux sur l'étagère haute
    m.cyl(0.038, 0.155, bouteille, at=(-0.095, -0.150, 0.828), seg=8, b=0)
    m.cyl(0.038, 0.135, BLEU, at=(0.015, -0.180, 0.828), seg=8, b=0)
    m.cyl(0.048, 0.110, JAUNE, at=(0.115, -0.135, 0.828), seg=8, b=0)
    # Pare-choc avant atteignant y = +0.450 -> longueur 0.90 exacte
    m.boite(0.340, 0.026, 0.034, PLASTIQUE_NOIR, at=(0, 0.437, 0.116), b=0)
