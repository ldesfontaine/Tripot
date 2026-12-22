"""Panneau plan de métro : totem double face rétroéclairé avec schéma de lignes colorées."""

from tripot.couleurs import ACIER_SOMBRE, FONTE, JAUNE, ORANGE, VERT
from tripot.forme import Peinture

TAILLE = (1.10, 0.20, 1.90)
TRIANGLES = 900


def construire(m):
    cadre = Peinture(0x2F363D, brille=0.3, usure=0.35)
    fond_lum = Peinture(0xE8EEF2, lueur=0.55, usure=0)
    bleu = Peinture(0x2563A8, usure=0.1)
    orange = Peinture(0xD4622A, usure=0.1)
    rouge = Peinture(0xC93A32, usure=0.1)

    # Embase lestée anthracite (1.10 × 0.20 exact, z = 0 à 0.12)
    m.boite(0.200, 1.100, 0.085, FONTE, at=(0, 0, 0.000), b=0.010, pied=True)
    m.boite(0.150, 1.020, 0.065, cadre, at=(0, 0, 0.082), b=0, pied=True)

    # Deux montants verticaux latéraux et traverse haute (atteignent ±0.550 et z = 1.900)
    for sy in (-1, 1):
        m.boite(0.145, 0.072, 1.760, cadre, at=(0, 0.514 * sy, 0.140), b=0.008, pied=True)
    # Traverse haute et bandeau de titre bleu ligne
    m.boite(0.155, 1.100, 0.165, cadre, at=(0, 0, 1.735), b=0.010, pied=True)
    m.boite(0.164, 0.920, 0.065, bleu, at=(0, 0, 1.815), b=0)
    # Traverse basse du caisson
    m.boite(0.145, 0.980, 0.110, cadre, at=(0, 0, 0.340), b=0, pied=True)

    # Caisson lumineux central double face (z = 0.45 à 1.73)
    m.boite(0.120, 0.955, 1.285, fond_lum, at=(0, 0, 1.092), b=0)

    # Schéma stylisé de lignes de métro sur les DEUX faces (+X et -X), plans étagés sans surfaces confondues
    for sx in (-1, 1):
        # Ligne bleue horizontale centrale (plan 1 : 0.068)
        m.boite(0.012, 0.800, 0.032, bleu, at=(0.068 * sx, 0, 1.120), b=0)
        # Ligne orange diagonale + jaune/rouge (plan 2 : 0.072)
        m.boite(0.012, 0.780, 0.030, orange, at=(0.072 * sx, 0, 1.080), rot=(36 * sx, 0, 0), b=0)
        m.boite(0.012, 0.480, 0.026, JAUNE, at=(0.072 * sx, -0.140 * sx, 1.380), b=0)
        m.boite(0.012, 0.026, 0.440, rouge, at=(0.072 * sx, -0.260 * sx, 0.880), b=0)
        # Ligne verte verticale (plan 3 : 0.076)
        m.boite(0.012, 0.030, 0.920, VERT, at=(0.076 * sx, 0.160 * sx, 1.090), b=0)
        # Stations de correspondance (plan 4 : 0.082)
        for y_s, z_s in ((0.160 * sx, 1.120), (-0.260 * sx, 1.120), (0.0, 1.120), (0.160 * sx, 1.380)):
            m.boite(0.014, 0.058, 0.058, cadre, at=(0.082 * sx, y_s, z_s), b=0)
        # Encart légende discret en bas du plan
        m.boite(0.012, 0.760, 0.085, ACIER_SOMBRE, at=(0.068 * sx, 0, 0.560), b=0)
