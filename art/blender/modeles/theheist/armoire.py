"""Armoire technique de métro : tôle gris-vert industriel, double porte à ouïes, poignées, conduits et panneau danger."""

from tripot.couleurs import ACIER_SOMBRE, FONTE, JAUNE, PLASTIQUE_NOIR, VOYANT
from tripot.forme import Peinture

TAILLE = (1.00, 0.60, 1.20)
TRIANGLES = 900


def construire(m):
    tole = Peinture(0x5F706A, brille=0.25, usure=0.4)
    tole_sombre = Peinture(0x495752, brille=0.25, usure=0.4)
    danger = Peinture(0xE0AE2B, usure=0.2)

    # Socle industriel en fonte (z = 0 à 0.10)
    m.boite(0.550, 0.940, 0.100, FONTE, at=(-0.005, 0, 0.000), b=0, pied=True)

    # Caisson principal (x de -0.295 à +0.265, y de -0.475 à +0.475, z de 0.098 à 1.165)
    m.boite(0.560, 0.950, 1.067, tole, at=(-0.015, 0, 0.098), b=0.014, pied=True)
    # Capot supérieur légèrement débordant en pente douce (atteint z = 1.200 exact)
    m.boite(0.585, 0.980, 0.042, tole_sombre, at=(-0.008, 0, 1.158), b=0.008, pied=True)

    # Double porte en façade (+X) séparée par un joint central vertical
    for sy in (-1, 1):
        m.boite(0.028, 0.448, 0.990, tole, at=(0.272, 0.232 * sy, 0.630), b=0.008)
        # Charnières extérieures sombres
        for z_c in (0.310, 0.950):
            m.boite(0.022, 0.024, 0.068, FONTE, at=(0.278, 0.456 * sy, z_c), b=0)
        # Ouïes d'aération (4 lamelles en bas et 4 en haut de chaque porte)
        for z_base in (0.230, 0.890):
            for k in range(4):
                m.boite(0.012, 0.290, 0.014, tole_sombre, at=(0.287, 0.232 * sy, z_base + k * 0.032), b=0)

    # Poignées en T noires au centre des deux portes (atteignent x = +0.300 -> profondeur exacte 0.60)
    for sy in (-1, 1):
        m.boite(0.018, 0.036, 0.095, PLASTIQUE_NOIR, at=(0.288, 0.055 * sy, 0.635), b=0)
        m.boite(0.014, 0.022, 0.072, ACIER_SOMBRE, at=(0.294, 0.055 * sy, 0.635), b=0)

    # Plaque jaune triangle haute tension bien en relief devant la porte (-Y) + voyant vert en haut
    m.plaque([(-0.075, -0.055), (0.075, -0.055), (0.0, 0.085)], 0.012, danger, at=(0.285, -0.232, 0.640), rot=(90, 0, 90), b=0)
    m.boite(0.012, 0.020, 0.065, PLASTIQUE_NOIR, at=(0.298, -0.232, 0.645), rot=(18, 0, 0), b=0)
    m.boite(0.020, 0.036, 0.026, VOYANT, at=(0.289, 0.232, 1.070), b=0)

    # Deux gaines / conduits électriques métalliques sur les flancs (atteignent y = ±0.500 -> largeur exacte 1.00)
    for sy in (-1, 1):
        m.cyl(0.025, 0.860, ACIER_SOMBRE, at=(-0.060, 0.475 * sy, 0.160), seg=8, b=0)
        for z_col in (0.340, 0.780):
            m.boite(0.068, 0.052, 0.030, FONTE, at=(-0.060, 0.474 * sy, z_col), b=0)

    # Dos technique habillé : plaque de maintenance boulonnée, ouïes d'aération et passe-câble (-X, atteint -0.305)
    m.boite(0.016, 0.780, 0.880, tole_sombre, at=(-0.292, 0, 0.630), b=0)
    for z_v in (0.910, 0.945, 0.980):
        m.boite(0.014, 0.520, 0.016, FONTE, at=(-0.298, 0, z_v), b=0)
    for sy in (-1, 1):
        m.boite(0.014, 0.036, 0.880, ACIER_SOMBRE, at=(-0.298, 0.375 * sy, 0.630), b=0)
    m.cyl(0.042, 0.022, FONTE, at=(-0.285, -0.220, 0.280), rot=(0, -90, 0), seg=8, b=0)
