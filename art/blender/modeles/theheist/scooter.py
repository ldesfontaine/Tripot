"""Scooter urbain : phare vers +X jeu (+Y Blender), tablier galbé, coques arrière, selle et rétroviseurs."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, AMPOULE, CAOUTCHOUC, CREME, FONTE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (1.70, 0.60, 1.10)
TRIANGLES = 1800


def construire(m):
    carrosserie = Peinture(0x4D7A5E, brille=0.45, usure=0.25)
    selle = Peinture(0x5A3624, usure=0.3)
    feu_ar = Peinture(0xE03A2E, lueur=1.8, usure=0)
    cligno = Peinture(0xF0A030, brille=0.5, usure=0.1)

    # Deux roues (rayon 0.225 -> posent à z = 0 exact)
    for y_roue in (-0.560, 0.585):
        with m.pose(at=(0, y_roue, 0.225), rot=(0, 90, 0)):
            m.cyl(0.225, 0.115, CAOUTCHOUC, at=(0, 0, -0.0575), seg=14, b=0.024)
            m.cyl(0.125, 0.124, ACIER, at=(0, 0, -0.062), seg=10, b=0)
            m.cyl(0.048, 0.145, FONTE, at=(0, 0, -0.0725), seg=8, b=0)

    # Garde-boue avant galbé épousant le haut de la roue avant (atteint y = +0.850 -> longueur 1.70 exacte)
    m.tore(0.232, 0.038, carrosserie, at=(0, 0.580, 0.235), rot=(0, 90, 0), arc=(112, 215), seg=10, rond=5, ech=(1.0, 1.0, 1.35))
    # Fourche avant reliant l'axe de roue avant au guidon
    for sx in (-1, 1):
        m.cyl(0.020, 0.560, ACIER_SOMBRE, at=(0.066 * sx, 0.578, 0.225), rot=(16, 0, 0), seg=6, b=0)

    # Plancher repose-pieds et poutre centrale
    m.boite(0.360, 0.560, 0.068, carrosserie, at=(0, 0.165, 0.225), b=0.014)
    m.boite(0.315, 0.460, 0.016, CAOUTCHOUC, at=(0, 0.165, 0.264), b=0)
    m.boite(0.110, 0.540, 0.065, PLASTIQUE_NOIR, at=(0, 0.165, 0.285), b=0.010)

    # Tablier avant incliné + cravate crème
    m.boite(0.410, 0.155, 0.650, carrosserie, at=(0, 0.505, 0.565), rot=(18, 0, 0), b=0.032, haut=(0.74, 0.85))
    m.boite(0.085, 0.055, 0.440, CREME, at=(0, 0.595, 0.555), rot=(18, 0, 0), b=0.010)
    for sx in (-1, 1):
        m.boite(0.048, 0.028, 0.055, cligno, at=(0.145 * sx, 0.565, 0.650), rot=(18, 0, 0), b=0)

    # Coque arrière profilée + flancs galbés
    m.boite(0.400, 0.720, 0.390, carrosserie, at=(0, -0.420, 0.495), b=0.060, haut=(0.80, 0.86))
    for sx in (-1, 1):
        m.boite(0.115, 0.650, 0.285, carrosserie, at=(0.180 * sx, -0.450, 0.470), b=0.040)
        m.boite(0.024, 0.450, 0.024, ACIER, at=(0.240 * sx, -0.440, 0.500), b=0)

    # Selle biplace et porte-bagages/poignée arrière chrome
    m.boite(0.300, 0.630, 0.135, selle, at=(0, -0.355, 0.735), b=0.032)
    m.boite(0.250, 0.140, 0.032, ACIER, at=(0, -0.730, 0.745), b=0.008)

    # Feu arrière rouge, plaque et bavette (atteint y = -0.848 -> longueur 1.70 exacte)
    m.boite(0.130, 0.065, 0.082, feu_ar, at=(0, -0.790, 0.585), rot=(-14, 0, 0), b=0.010)
    m.boite(0.155, 0.026, 0.145, CREME, at=(0, -0.822, 0.425), rot=(-22, 0, 0), b=0)
    m.boite(0.165, 0.032, 0.190, PLASTIQUE_NOIR, at=(0, -0.805, 0.395), rot=(-22, 0, 0), b=0)

    # Pot d'échappement côté droit et béquille latérale discrète inclinée
    m.cyl(0.050, 0.440, FONTE, at=(-0.185, -0.360, 0.240), rot=(78, 0, 0), seg=8, b=0.010)
    m.cyl(0.024, 0.090, ACIER, at=(-0.185, -0.680, 0.305), rot=(78, 0, 0), seg=6, b=0)
    m.boite(0.024, 0.024, 0.240, FONTE, at=(0.125, -0.180, 0.115), rot=(22, -16, 0), b=0)

    # Guidon, compteur et phare avant (+Y)
    m.boite(0.250, 0.180, 0.130, carrosserie, at=(0, 0.425, 0.905), b=0.028)
    m.cyl(0.072, 0.055, ACIER, at=(0, 0.505, 0.905), rot=(-90, 0, 0), seg=10, b=0.008)
    m.cyl(0.058, 0.024, AMPOULE, at=(0, 0.548, 0.905), rot=(-90, 0, 0), seg=10, b=0)
    m.cyl(0.048, 0.024, PLASTIQUE_NOIR, at=(0, 0.405, 0.962), rot=(-30, 0, 0), seg=8, b=0)
    m.cyl(0.016, 0.520, ACIER, at=(-0.260, 0.385, 0.905), rot=(0, 90, 0), seg=6, b=0)
    for sx in (-1, 1):
        m.cyl(0.022, 0.125, CAOUTCHOUC, at=(0.175 * sx, 0.378, 0.905), rot=(0, 90 * sx, -8 * sx), seg=6, b=0)
        m.boite(0.014, 0.014, 0.120, ACIER_SOMBRE, at=(0.185 * sx, 0.410, 1.010), rot=(0, 16 * sx, 0), b=0)
        m.boite(0.092, 0.034, 0.062, ACIER_SOMBRE, at=(0.228 * sx, 0.415, 1.069), b=0.008)
        m.boite(0.078, 0.010, 0.048, ACIER, at=(0.228 * sx, 0.398, 1.069), b=0)
