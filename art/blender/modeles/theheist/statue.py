"""Statue Art déco de casino : piédestal en marbre chaud et figure drapée ailée en bronze patiné."""

from tripot.couleurs import BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture, Section as S, Volume

TAILLE = (0.70, 0.70, 1.90)
TRIANGLES = 1800


def construire(m):
    marbre = Peinture(0xDDD2BE, usure=0.2)
    marbre_sombre = Peinture(0xC6B8A0, usure=0.2)
    bronze = Peinture(0x7A6850, brille=0.55, usure=0.45)
    bronze_clair = Peinture(0x9C8664, brille=0.65, usure=0.4)
    or_laiton = LAITON

    # --- Piédestal en marbre chaud (z = 0 à 0.76, emprise exacte 0.70 × 0.70) ---
    m.boite(0.700, 0.700, 0.085, BOIS_SOMBRE, at=(0, 0, 0.000), b=0.010, pied=True)
    m.boite(0.620, 0.620, 0.085, marbre, at=(0, 0, 0.082), b=0.012, pied=True)
    m.boite(0.500, 0.500, 0.490, marbre, at=(0, 0, 0.165), b=0.014, pied=True)
    # Panneaux en creux sur les 4 faces + cartouche laiton en façade (+X)
    for rot_z in (0, 90, 180, 270):
        with m.pose(rot=(0, 0, rot_z)):
            m.boite(0.018, 0.360, 0.360, marbre_sombre, at=(0.248, 0, 0.410), b=0)
    m.boite(0.022, 0.210, 0.075, or_laiton, at=(0.256, 0, 0.410), b=0)
    # Corniche de piédestal + socle de statue (z = 0.65 à 0.78)
    m.boite(0.580, 0.580, 0.075, marbre, at=(0, 0, 0.650), b=0.012, pied=True)
    m.cyl(0.240, 0.060, bronze, at=(0, 0, 0.720), seg=12, b=0.008)

    # --- Figure stylisée Art déco en bronze patiné (z = 0.78 à 1.90) ---
    # Drapé colonne montant de la base aux épaules (volume tendu, silhouette sculpturale)
    corps = Volume(
        [
            S(0.775, 0.180, 0.200, 0.185, n=2.4),
            S(0.950, 0.145, 0.165, 0.155, n=2.4),
            S(1.160, 0.115, 0.130, 0.120, n=2.4),
            S(1.320, 0.105, 0.120, 0.105, n=2.4),
            S(1.480, 0.120, 0.175, 0.110, n=2.6),
            S(1.560, 0.085, 0.120, 0.080, n=2.4),
            S(1.605, 0.055, 0.058, 0.055, n=2.2),
        ]
    )
    m.volume(corps, bronze, tranches=7, tour=12, bouts=(0, 0.015))

    # Plis verticaux de drapé stylisés et ceinture dorée
    for sy in (-1, 1):
        m.boite(0.055, 0.036, 0.540, bronze_clair, at=(0.115, 0.072 * sy, 1.045), rot=(0, 7, 14 * sy), b=0)
    m.cyl(0.125, 0.038, or_laiton, at=(0, 0, 1.290), seg=12, b=0)

    # Tête classique stylisée avec diadème/couronne Art déco
    m.boule(0.086, bronze_clair, at=(0.012, 0, 1.690), ech=(1.05, 0.90, 1.18), seg=10)
    m.tore(0.084, 0.014, or_laiton, at=(0.012, 0, 1.725), rot=(0, -14, 0), seg=10, rond=4)

    # Bras levés portant un astre/globe doré devant/au-dessus de la tête (atteint z = 1.900 exact)
    for sy in (-1, 1):
        m.tube(
            [(0.010, 0.165 * sy, 1.500), (0.095, 0.170 * sy, 1.610), (0.090, 0.092 * sy, 1.765)],
            lambda t: 0.042 - 0.010 * t,
            bronze,
            pas=4,
            rond=6,
        )
    m.boule(0.078, or_laiton, at=(0.085, 0, 1.795), seg=10)
    m.tore(0.098, 0.010, bronze_clair, at=(0.085, 0, 1.795), rot=(0, 62, 0), seg=12, rond=4)

    # Deux ailes Art déco en éventail étagé (3 pennes effilées par aile, dans ±0.345 -> largeur 0.70 exacte)
    for sy in (-1, 1):
        for dx, dz, h_p, w_p, tilt, col in (
            (-0.080, 1.620, 0.340, 0.095, 22, bronze_clair),
            (-0.092, 1.535, 0.300, 0.085, 36, or_laiton),
            (-0.102, 1.455, 0.240, 0.075, 50, bronze),
        ):
            m.boite(0.026, w_p, h_p, col, at=(dx, (0.145 + (tilt - 22) * 0.0012) * sy, dz), rot=(-tilt * sy, -10, 16 * sy), b=0, haut=(0.75, 0.32))
