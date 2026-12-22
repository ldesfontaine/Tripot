"""Distributeur de boissons : vitrine éclairée, rangées de canettes, façade rouge, trappe."""

from tripot.couleurs import ACIER, BLANC, ECRAN, JAUNE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (1.00, 0.80, 1.90)
TRIANGLES = 1800
OMBRE = 0.35


def construire(m):
    rouge, sombre = Peinture(0xB8382F, usure=0.35), Peinture(0x7F2620, usure=0.3)
    m.boite(0.76, 0.96, 0.09, PLASTIQUE_NOIR, at=(-0.01, 0, 0), b=0.01, pied=True)
    m.boite(0.70, 1.00, 1.81, rouge, at=(-0.05, 0, 0.09), b=0.030, pied=True)
    # Porte : cadre en relief autour de la vitrine.
    for y, l in ((0.405, 0.19), (-0.4825, 0.035)):
        m.boite(0.09, l - 0.004, 1.76, rouge, at=(0.345, y, 0.98), b=0.018)
    m.boite(0.09, 0.80, 0.190, rouge, at=(0.345, -0.085, 1.770), b=0.018)
    m.boite(0.09, 0.80, 0.460, rouge, at=(0.345, -0.085, 0.330), b=0.018)
    # Fond éclairé, étagères et canettes : un modèle de canette, six couleurs.
    m.boite(0.012, 0.77, 1.12, Peinture(0xDCEBF2, lueur=0.75, usure=0), at=(0.306, -0.080, 1.118), b=0)
    couleurs = [Peinture(c, usure=0.2) for c in (0xD8472F, 0xE9B33A, 0x3D7FB5, 0x5A9A56, 0xEDE9E1, 0xE07A33)]
    for r in range(4):
        z = 0.575 + r * 0.275
        m.boite(0.055, 0.77, 0.014, ACIER, at=(0.338, -0.080, z), b=0)
        for i in range(6):
            p = couleurs[(i // 2 + r * 2) % 6]
            y = 0.245 - i * 0.130
            m.tour([(0.038, 0.010), (0.038, 0.150), (0.028, 0.168)], p, at=(0.345, y, z + 0.004), seg=6)
            m.tour([(0.028, 0.168), (0, 0.166)], ACIER, at=(0.345, y, z + 0.004), seg=6)
    # Panneau de commande : écran, clavier, fente, monnaie.
    m.boite(0.016, 0.120, 0.075, ECRAN, at=(0.392, 0.405, 1.395), b=0.004)
    m.boite(0.014, 0.130, 0.210, PLASTIQUE_NOIR, at=(0.391, 0.405, 1.205), b=0.004)
    for i in range(9):
        m.boite(0.010, 0.028, 0.034, BLANC, at=(0.398, 0.442 - (i % 3) * 0.037, 1.262 - (i // 3) * 0.052), b=0)
    m.boite(0.016, 0.075, 0.018, ACIER, at=(0.392, 0.405, 1.040), b=0.003)
    m.boite(0.018, 0.100, 0.110, ACIER, at=(0.392, 0.405, 0.900), b=0.006)
    m.boite(0.012, 0.070, 0.060, PLASTIQUE_NOIR, at=(0.398, 0.405, 0.890), b=0)
    # Trappe, marque : une vague peinte plutôt qu'un nom.
    m.boite(0.018, 0.540, 0.150, sombre, at=(0.388, -0.085, 0.300), b=0.006)
    m.boite(0.020, 0.500, 0.100, PLASTIQUE_NOIR, at=(0.390, -0.085, 0.292), b=0.004)
    for k, (p, dz) in enumerate(((BLANC, 0.0), (JAUNE, -0.045))):
        m.tube([(0.390, 0.27, 1.745 + dz), (0.390, 0.10, 1.810 + dz), (0.390, -0.15, 1.760 + dz), (0.390, -0.43, 1.815 + dz)], 0.017 if k == 0 else 0.010, p, pas=7, rond=4)
    # Flancs et dos : la même vague, une grille d'aération, le câble.
    for s in (1, -1):
        for p, z, h in ((BLANC, 1.52, 0.050), (JAUNE, 1.45, 0.028)):
            m.plaque([(-0.36, z), (-0.10, z + 0.085), (0.12, z - 0.02), (0.27, z + 0.05), (0.27, z + 0.05 + h), (0.12, z - 0.02 + h), (-0.10, z + 0.085 + h), (-0.36, z + h)], 0.004, p, at=(0, 0.501 * s + 0.002, 0), rot=(90, 0, 0), b=0)
    for i in range(6):
        m.boite(0.008, 0.52, 0.022, sombre, at=(-0.401, 0, 0.36 + i * 0.055), rot=(0, 24, 0), b=0)
    m.boite(0.006, 0.30, 0.22, BLANC, at=(-0.401, 0, 1.30), b=0)
