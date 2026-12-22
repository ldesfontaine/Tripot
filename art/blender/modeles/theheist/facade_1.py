"""Façade de boutique variante 1 (épicerie / boulangerie pierre craie, vitrines éclairées garnies, porte 1,60 m)."""

from tripot.couleurs import AMPOULE, BOIS, BOIS_SOMBRE, CREME, FONTE, LAITON, TERRE_CUITE, VERT
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    pierre = Peinture(0xE4D8C4, usure=0.25)
    pierre_claire = Peinture(0xEFE6D5, usure=0.2)
    ardoise = Peinture(0x4A4E54, usure=0.35)
    lueur_vitrine = Peinture(0xFFE0A8, lueur=0.72, usure=0)
    pain = Peinture(0xD49B4E, usure=0.2)
    cadre = BOIS_SOMBRE

    # Porte centrale ouverte de 1.60 m (y de -0.80 à +0.80, z de 0 à 2.42).
    # Trumeaux arrêtés à y = ±0.83 (largeur 1.17, centre 1.415) et sous le linteau (z = 2.42) :
    # zéro face confondue avec le piédroit, zéro fente sombre à côté du linteau !
    for s in (-1, 1):
        yc = 1.415 * s
        # Soubassement ardoise (y de ±0.83 à ±2.00, z = 0 à 0.72)
        m.boite(0.440, 1.170, 0.720, ardoise, at=(-0.030, yc, 0.000), b=0.010, pied=True)
        # Trumeau pierre arrêté sous le bloc haut (z = 0.72 à 2.42)
        m.boite(0.400, 1.170, 1.700, pierre, at=(-0.040, yc, 0.720), b=0, pied=True)

        # Vitrine éclairée : fond lumineux chaud (+0.160..+0.180), châssis bois saillant (+0.160..+0.240)
        yv = 1.430 * s
        m.boite(0.020, 0.800, 1.480, lueur_vitrine, at=(0.170, yv, 1.560), b=0)
        for dy_c in (-0.415, 0.415):
            m.boite(0.085, 0.052, 1.560, cadre, at=(0.198, yv + dy_c, 1.560), b=0)
        for z_c in (0.805, 2.315):
            m.boite(0.085, 0.882, 0.052, cadre, at=(0.198, yv, z_c), b=0)
        # Étagères intérieures + silhouettes produits
        for z_et in (1.160, 1.660):
            m.boite(0.068, 0.760, 0.024, BOIS, at=(0.200, yv, z_et), b=0)
        m.boite(0.050, 0.210, 0.115, pain, at=(0.205, yv - 0.21, 1.230), b=0.014)
        m.cyl(0.062, 0.155, TERRE_CUITE, at=(0.205, yv + 0.02, 1.175), seg=8, b=0)
        m.boite(0.048, 0.160, 0.140, CREME, at=(0.205, yv + 0.23, 1.245), b=0)
        for dy_b, h_b, col in ((-0.23, 0.24, VERT), (-0.06, 0.19, pain), (0.11, 0.26, TERRE_CUITE), (0.26, 0.18, LAITON)):
            m.cyl(0.036, h_b, col, at=(0.205, yv + dy_b, 1.675), seg=6, b=0)

        # Appui de vitrine mouluré en pierre claire
        m.boite(0.110, 0.940, 0.085, pierre_claire, at=(0.210, yv, 0.745), b=0.010)
        # Pilastre d'angle extérieur en pierre claire (dépasse devant le mur)
        m.boite(0.080, 0.160, 3.740, pierre_claire, at=(0.180, 1.920 * s, 0.000), b=0.010, pied=True)
        # Piédroit bois de porte 1.60 m (y de ±0.80 à ±0.92, dépasse devant ET derrière)
        m.boite(0.480, 0.120, 2.460, cadre, at=(-0.020, 0.860 * s, 0.000), b=0.010, pied=True)

    # UN SEUL bloc mural continu de 4.00 m au-dessus de la porte (z = 2.42 à 3.74) : aucune fente verticale !
    m.boite(0.400, 4.000, 1.320, pierre, at=(-0.040, 0, 2.420), b=0, pied=True)
    m.boite(0.480, 1.840, 0.130, cadre, at=(-0.020, 0, 2.420), b=0.010, pied=True)
    # Imposte lumineuse + applique au-dessus de la porte
    m.boite(0.020, 1.340, 0.250, lueur_vitrine, at=(0.172, 0, 2.750), b=0)
    for z_i in (2.615, 2.885):
        m.boite(0.065, 1.440, 0.038, cadre, at=(0.188, 0, z_i), b=0)
    m.boule(0.055, AMPOULE, at=(0.225, 0, 2.535), seg=8)

    # Bandeau d'enseigne horizontal ardoise + filets laiton + potence latérale
    m.boite(0.085, 3.540, 0.450, ardoise, at=(0.200, 0, 3.300), b=0.010)
    for z_f in (3.100, 3.500):
        m.boite(0.024, 3.420, 0.028, LAITON, at=(0.250, 0, z_f), b=0)
    m.boite(0.110, 0.026, 0.026, FONTE, at=(0.225, 1.820, 3.320), b=0)

    # Grande corniche haute moulurée (hauteur exacte 4.00 m)
    m.boite(0.500, 4.000, 0.110, pierre_claire, at=(-0.010, 0, 3.740), b=0.012, pied=True)
    m.boite(0.560, 4.000, 0.150, pierre_claire, at=(0.000, 0, 3.850), b=0.016, pied=True)
    for y_c in (-1.65, -0.82, 0.0, 0.82, 1.65):
        m.boite(0.100, 0.095, 0.140, pierre_claire, at=(0.205, y_c, 3.690), b=0)
