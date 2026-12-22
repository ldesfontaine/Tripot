"""Façade de boutique variante 2 (bijouterie ocre et brique, pignon central étagé, vitrines éclairées, porte 1,60 m)."""

from tripot.couleurs import AMPOULE, CREME, FONTE, LAITON, ROUGE
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    ocre = Peinture(0xD8B07C, usure=0.25)
    brique = Peinture(0xA85E4B, usure=0.35)
    pierre = CREME
    metal = Peinture(0x344A42, usure=0.35)
    lueur_vitrine = Peinture(0xFFE3B0, lueur=0.78, usure=0)
    velours = Peinture(0x7A222C, usure=0.1)

    # Porte centrale ouverte de 1.60 m (y de -0.80 à +0.80, z de 0 à 2.42).
    # Trumeaux arrêtés à y = ±0.83 et à z = 2.42 ; UN SEUL bloc continu de 4.00 m au-dessus de la porte !
    for s in (-1, 1):
        yc = 1.415 * s
        # Soubassement brique (y de ±0.83 à ±2.00, z = 0 à 0.78)
        m.boite(0.430, 1.170, 0.780, brique, at=(-0.035, yc, 0.000), b=0.008, pied=True)
        # Trumeau ocre arrêté sous le linteau (z = 0.78 à 2.42)
        m.boite(0.400, 1.170, 1.640, ocre, at=(-0.040, yc, 0.780), b=0, pied=True)

        # Vitrine lumineuse encadrée de ferronnerie vert sombre (zéro coplanarité : fond à 0.172, cadre jusqu'à 0.240)
        yv = 1.460 * s
        m.boite(0.020, 0.760, 1.380, lueur_vitrine, at=(0.172, yv, 1.580), b=0)
        for dy_c in (-0.400, 0.400):
            m.boite(0.080, 0.052, 1.460, metal, at=(0.200, yv + dy_c, 1.580), b=0)
        for z_c in (0.875, 2.285):
            m.boite(0.080, 0.852, 0.052, metal, at=(0.200, yv, z_c), b=0)
        m.boite(0.068, 0.720, 0.140, velours, at=(0.200, yv, 0.960), b=0)
        m.boite(0.055, 0.720, 0.022, LAITON, at=(0.200, yv, 1.520), b=0)
        for dy_j in (-0.20, 0.0, 0.20):
            m.boite(0.045, 0.110, 0.160, velours, at=(0.205, yv + dy_j, 1.110), b=0)
            m.boule(0.032, LAITON, at=(0.212, yv + dy_j, 1.225), seg=6)
            m.cyl(0.036, 0.150, LAITON if dy_j == 0 else ROUGE, at=(0.205, yv + dy_j, 1.535), seg=6, b=0)
        m.boite(0.110, 0.900, 0.080, pierre, at=(0.210, yv, 0.815), b=0.010)
        # Chaînage d'angle en brique en relief devant le mur ocre
        for k in range(4):
            w = 0.20 if k % 2 == 0 else 0.14
            m.boite(0.055, w, 0.44, brique, at=(0.188, (2.000 - w / 2) * s, 1.06 + k * 0.56), b=0)
        # Encadrement de porte pierre (y de ±0.80 à ±0.92, dépasse devant ET derrière)
        m.boite(0.480, 0.120, 2.480, pierre, at=(-0.020, 0.860 * s, 0.000), b=0.010, pied=True)
        # Corniche basse latérale (y de ±0.98 à ±2.00 -> s'arrête nettement hors du pignon central)
        m.boite(0.490, 1.020, 0.120, brique, at=(-0.015, 1.490 * s, 3.320), b=0.008, pied=True)
        m.boite(0.540, 1.020, 0.085, pierre, at=(0.000, 1.490 * s, 3.440), b=0.010, pied=True)

    # UN SEUL bloc mural ocre continu de 4.00 m au-dessus de la porte (z = 2.42 à 3.32) : zéro fente !
    m.boite(0.400, 4.000, 0.900, ocre, at=(-0.040, 0, 2.420), b=0, pied=True)
    # Linteau pierre
    m.boite(0.480, 1.880, 0.150, pierre, at=(-0.020, 0, 2.420), b=0.010, pied=True)
    # Enseigne centrale + deux appliques
    m.boite(0.085, 1.620, 0.400, metal, at=(0.205, 0, 2.980), b=0.010)
    m.boite(0.024, 1.460, 0.280, pierre, at=(0.254, 0, 2.980), b=0)
    for s in (-1, 1):
        m.boite(0.060, 0.055, 0.085, FONTE, at=(0.195, 1.15 * s, 2.980), b=0)
        m.boule(0.045, AMPOULE, at=(0.232, 1.15 * s, 2.980), seg=8)

    # Pignon central brique et couronnement pierre (y de -0.98 à +0.98, z = 3.32 à 4.00)
    m.boite(0.400, 1.960, 0.200, ocre, at=(-0.040, 0, 3.320), b=0, pied=True)
    m.boite(0.500, 1.960, 0.280, brique, at=(-0.010, 0, 3.520), b=0.010, pied=True)
    m.boite(0.560, 1.460, 0.200, pierre, at=(0.000, 0, 3.800), b=0.014, haut=(0.94, 0.78), pied=True)
    # Médaillon d'horloge lumineux au centre du fronton
    m.cyl(0.165, 0.045, LAITON, at=(0.240, 0, 3.660), rot=(0, 90, 0), seg=12, b=0)
    m.cyl(0.130, 0.022, AMPOULE, at=(0.278, 0, 3.660), rot=(0, 90, 0), seg=12, b=0)
