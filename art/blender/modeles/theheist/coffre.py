"""Coffre-fort blindé : acier anthracite riveté, porte épaisse, volant à rayons et cadran en laiton."""

from tripot.couleurs import ACIER_SOMBRE, FONTE, LAITON
from tripot.forme import Peinture

TAILLE = (0.80, 0.70, 1.00)
TRIANGLES = 900


def construire(m):
    acier = Peinture(0x525A64, brille=0.35, usure=0.45)
    bande = Peinture(0x3B414A, brille=0.35, usure=0.4)
    laiton = LAITON

    # Quatre pieds massifs en fonte (z = 0 à 0.075)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.boite(0.125, 0.125, 0.080, FONTE, at=(0.245 * sx, 0.295 * sy, 0.000), b=0.010, pied=True)

    # Caisse blindée principale (x de -0.350 à +0.280, y de -0.390 à +0.390, z de 0.072 à 0.990)
    m.boite(0.630, 0.780, 0.918, acier, at=(-0.035, 0, 0.072), b=0.022, pied=True)

    # Corniches haute et basse rivetées (atteignent ±0.400 en Y et 1.000 en Z)
    m.boite(0.650, 0.800, 0.056, bande, at=(-0.035, 0, 0.072), b=0.008, pied=True)
    m.boite(0.650, 0.800, 0.062, bande, at=(-0.035, 0, 0.938), b=0.010, pied=True)

    # Porte blindée saillante en façade (+X) + encadrement
    m.boite(0.044, 0.670, 0.770, bande, at=(0.282, 0, 0.535), b=0.010)
    m.boite(0.036, 0.600, 0.700, acier, at=(0.294, 0, 0.535), b=0.010)

    # Deux gros gonds cylindriques laiton à gauche (+Y)
    for z_g in (0.310, 0.755):
        m.cyl(0.028, 0.115, laiton, at=(0.304, 0.335, z_g - 0.0575), seg=8, b=0)
        m.boite(0.034, 0.055, 0.036, bande, at=(0.295, 0.315, z_g), b=0)

    # Volant d'ouverture à 4 rayons en laiton (atteint x = +0.350 -> profondeur exacte 0.70)
    with m.pose(at=(0.334, -0.055, 0.495), rot=(0, 90, 0)):
        m.tore(0.115, 0.014, laiton, seg=12, rond=4)
        m.cyl(0.034, 0.045, laiton, at=(0, 0, -0.028), seg=8, b=0)
        for a in (0, 90):
            m.boite(0.220, 0.018, 0.016, laiton, at=(0, 0, 0), rot=(0, 0, a), b=0)

    # Cadran à combinaison au-dessus du volant + plaque de marque
    m.cyl(0.052, 0.024, ACIER_SOMBRE, at=(0.308, -0.055, 0.710), rot=(0, 90, 0), seg=10, b=0)
    m.cyl(0.036, 0.030, laiton, at=(0.312, -0.055, 0.710), rot=(0, 90, 0), seg=8, b=0)
    m.boite(0.016, 0.240, 0.045, laiton, at=(0.312, 0.020, 0.835), b=0)

    # Bandes de renfort sur les côtés + dos blindé habillé (plaque rivetée et montants, atteint -0.350 sans coplanarité)
    for sy in (-1, 1):
        m.boite(0.560, 0.022, 0.050, bande, at=(-0.035, 0.391 * sy, 0.535), b=0)
    m.boite(0.020, 0.620, 0.660, bande, at=(-0.346, 0, 0.535), b=0)
    for sy in (-1, 1):
        m.boite(0.016, 0.042, 0.780, ACIER_SOMBRE, at=(-0.352, 0.250 * sy, 0.535), b=0)
        for z_r in (0.240, 0.830):
            m.boite(0.018, 0.036, 0.036, laiton, at=(-0.354, 0.250 * sy, z_r), b=0)
