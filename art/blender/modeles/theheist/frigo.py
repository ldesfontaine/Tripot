"""Réfrigérateur de boutique rétro : double porte bombée, poignées chrome, grille arrière et socle."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, CAOUTCHOUC, CREME, FONTE
from tripot.forme import Peinture

TAILLE = (0.70, 0.70, 1.80)
TRIANGLES = 1800


def construire(m):
    corps = CREME
    corps_om = Peinture(0xD8CCB0, usure=0.2)
    joint = CAOUTCHOUC
    chrome = ACIER

    # Pieds réglables et plinthe en retrait (z = 0 à 0.09)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.cyl(0.035, 0.045, CAOUTCHOUC, at=(0.25 * sx, 0.26 * sy, 0.000), seg=8, b=0.005)
    m.boite(0.600, 0.640, 0.085, FONTE, at=(-0.015, 0, 0.025), b=0.006, pied=True)
    # Grille d'aération sur la plinthe avant
    for i in range(5):
        m.boite(0.012, 0.460, 0.008, ACIER_SOMBRE, at=(0.288, 0, 0.040 + i * 0.014), b=0)

    # Caisse principale (x de -0.340 à +0.245, largeur 0.696, hauteur 0.105 à 1.792)
    m.boite(0.585, 0.696, 1.685, corps, at=(-0.048, 0, 0.105), b=0.038, seg=2, pied=True)

    # Joint de porte périphérique sombre
    m.boite(0.026, 0.672, 1.630, joint, at=(0.245, 0, 0.945), b=0.006)

    # Porte basse (compartiment principal, bombée vers +X)
    m.boite(0.072, 0.688, 1.075, corps, at=(0.284, 0, 0.665), b=0.024, seg=2, bombe=0.016)
    # Porte haute (congélateur)
    m.boite(0.072, 0.688, 0.525, corps, at=(0.284, 0, 1.500), b=0.024, seg=2, bombe=0.014)

    # Séparation visuelle et bandeau chrome sur la porte haute
    m.boite(0.016, 0.220, 0.028, chrome, at=(0.330, 0, 1.630), b=0.005)
    m.boite(0.014, 0.140, 0.012, Peinture(0xB84336, usure=0.2), at=(0.336, 0, 1.630), b=0.002)

    # Poignées chromées horizontales/verticales côté droit (-Y)
    for z_bas, z_haut in ((0.880, 1.150), (1.300, 1.490)):
        z_mid = (z_bas + z_haut) / 2
        h = z_haut - z_bas
        for z_att in (z_bas + 0.02, z_haut - 0.02):
            m.boite(0.046, 0.028, 0.028, chrome, at=(0.324, -0.265, z_att), b=0.005)
        m.boite(0.022, 0.024, h + 0.02, chrome, at=(0.340, -0.265, z_mid), b=0.007)

    # Charnières discrètes côté gauche (+Y)
    for z in (0.145, 1.225, 1.750):
        m.boite(0.040, 0.036, 0.024, chrome, at=(0.260, 0.332, z), b=0.005)

    # Dos technique : condenseur à tubes et logement compresseur
    m.boite(0.030, 0.560, 0.290, corps_om, at=(-0.330, 0, 0.250), b=0.008)
    m.cyl(0.085, 0.160, FONTE, at=(-0.295, -0.09, 0.160), rot=(0, 90, 0), seg=10, b=0.010)
    for y in (-0.23, 0.23):
        m.boite(0.018, 0.018, 1.060, ACIER_SOMBRE, at=(-0.342, y, 1.080), b=0.003)
    for k in range(9):
        m.boite(0.014, 0.480, 0.012, FONTE, at=(-0.343, 0, 0.600 + k * 0.118), b=0)
