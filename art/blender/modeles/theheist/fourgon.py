"""Fourgon de livraison : allongé sur X jeu (+Y Blender = avant/phares), cabine, caisse nervurée et galerie."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, AMPOULE, CAOUTCHOUC, CREME, FONTE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (4.40, 1.90, 2.10)
TRIANGLES = 2400


def construire(m):
    carrosserie = CREME
    bande = Peinture(0x35627A, brille=0.35, usure=0.25)
    vitre = Peinture(0x314452, brille=0.9, usure=0.08)
    feu_ar = Peinture(0xE03B2E, lueur=1.6, usure=0)
    cligno = Peinture(0xF0A030, brille=0.5, usure=0.1)

    # Quatre roues (rayon 0.34 -> posent à z = 0 ; sorties à 0.807 pour dépasser franchement le flanc de caisse à 0.900)
    for y_roue in (-1.340, 1.320):
        for sx in (-1, 1):
            with m.pose(at=(0.807 * sx, y_roue, 0.340), rot=(0, 90, 0)):
                m.cyl(0.340, 0.210, CAOUTCHOUC, at=(0, 0, -0.105), seg=14, b=0.032)
                m.cyl(0.195, 0.224, ACIER, at=(0, 0, -0.112), seg=10, b=0)
                m.cyl(0.080, 0.236, ACIER_SOMBRE, at=(0, 0, -0.118), seg=8, b=0)

    # Châssis bas de caisse
    m.boite(1.660, 4.020, 0.190, FONTE, at=(0, -0.020, 0.270), b=0, pied=True)

    # Caisse arrière utilitaire (y de -2.14 à +0.62, hauteur 0.42 à 2.01)
    m.boite(1.800, 2.760, 1.590, carrosserie, at=(0, -0.760, 0.420), b=0.055, pied=True)
    m.boite(1.820, 2.720, 0.290, bande, at=(0, -0.760, 0.875), b=0)
    for sx in (-1, 1):
        for y_p in (-1.62, -0.76, 0.10):
            m.boite(0.026, 0.720, 0.560, Peinture(0xDDD0B4, usure=0.2), at=(0.896 * sx, y_p, 1.440), b=0)
        # Baguettes de passages de roue discrètes
        for y_r in (-1.340, 1.320):
            m.boite(0.065, 0.760, 0.085, PLASTIQUE_NOIR, at=(0.885 * sx, y_r, 0.710), b=0.014)

    # Cabine avant : capot + bas de portes (y de +0.58 à +2.14)
    m.boite(1.780, 1.560, 0.760, carrosserie, at=(0, 1.360, 0.420), b=0.050, pied=True)
    m.boite(1.800, 1.480, 0.240, bande, at=(0, 1.340, 0.865), b=0)
    # Pavillon de cabine (s'incline vers l'arrière au-dessus du capot)
    m.boite(1.720, 1.180, 0.840, carrosserie, at=(0, 1.140, 1.150), b=0.055, haut=(0.90, 0.76), pied=True)

    # Pare-brise correctement incliné vers l'arrière (+18° autour de X -> haut vers -Y)
    m.boite(1.500, 0.055, 0.680, vitre, at=(0, 1.630, 1.540), rot=(18, 0, 0), b=0.008)
    # Montants de pare-brise fins encadrant la vitre
    for sx in (-1, 1):
        m.boite(0.065, 0.065, 0.700, carrosserie, at=(0.760 * sx, 1.625, 1.540), rot=(18, 0, 0), b=0)
        m.boite(0.045, 0.680, 0.520, vitre, at=(0.845 * sx, 1.100, 1.515), b=0)
        m.boite(0.030, 0.145, 0.036, PLASTIQUE_NOIR, at=(0.902 * sx, 0.900, 1.045), b=0)
        # Rétroviseurs latéraux (atteignent x = ±0.950 -> largeur exacte 1.90)
        m.boite(0.115, 0.028, 0.028, FONTE, at=(0.875 * sx, 1.545, 1.365), b=0)
        m.boite(0.068, 0.082, 0.215, PLASTIQUE_NOIR, at=(0.916 * sx, 1.545, 1.430), b=0.010)

    # Face avant (+Y, atteint +2.200)
    m.boite(1.860, 0.180, 0.220, PLASTIQUE_NOIR, at=(0, 2.110, 0.435), b=0.022)
    m.boite(1.120, 0.060, 0.300, FONTE, at=(0, 2.135, 0.805), b=0.010)
    for z_g in (0.72, 0.80, 0.88):
        m.boite(1.020, 0.022, 0.024, ACIER_SOMBRE, at=(0, 2.162, z_g), b=0)
    for sx in (-1, 1):
        m.boite(0.240, 0.060, 0.175, AMPOULE, at=(0.710 * sx, 2.130, 0.820), b=0.010)
        m.boite(0.095, 0.045, 0.140, cligno, at=(0.835 * sx, 2.110, 0.820), b=0)
    m.boite(0.420, 0.024, 0.105, ACIER, at=(0, 2.185, 0.460), b=0)

    # Face arrière (-Y, atteint -2.200)
    m.boite(1.840, 0.160, 0.210, PLASTIQUE_NOIR, at=(0, -2.120, 0.430), b=0.020)
    m.boite(0.022, 0.030, 1.440, FONTE, at=(0, -2.138, 1.240), b=0)
    for sx in (-1, 1):
        m.boite(0.680, 0.036, 0.460, vitre, at=(0.440 * sx, -2.135, 1.600), b=0)
        m.boite(0.110, 0.055, 0.340, feu_ar, at=(0.805 * sx, -2.135, 0.820), b=0)
        m.boite(0.045, 0.045, 0.115, PLASTIQUE_NOIR, at=(0.140 * sx, -2.155, 1.060), b=0)

    # Galerie de toit (haut exact = 2.100)
    for sx in (-1, 1):
        m.boite(0.040, 2.480, 0.042, ACIER_SOMBRE, at=(0.740 * sx, -0.760, 2.079), b=0)
        for y_p in (-1.85, -0.76, 0.33):
            m.boite(0.045, 0.045, 0.085, FONTE, at=(0.740 * sx, y_p, 2.010), b=0, pied=True)
    for y_t in (-1.85, -1.12, -0.39, 0.33):
        m.boite(1.480, 0.036, 0.036, ACIER_SOMBRE, at=(0, y_t, 2.068), b=0)
