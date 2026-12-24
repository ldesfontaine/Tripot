"""Chariot de service de casino : allongé sur X jeu (Y Blender), châssis laiton, plateaux noyer, seau à glace."""

from tripot.couleurs import ACIER, BOIS_SOMBRE, CAOUTCHOUC, LAITON, VERT
from tripot.forme import Peinture

TAILLE = (0.90, 0.50, 0.95)
TRIANGLES = 1250


def construire(m):
    laiton = LAITON
    bois = BOIS_SOMBRE
    verre = Peinture(0xC6DCE6, brille=0.95, usure=0.05)

    # Axes : longueur = Y Blender (X jeu, -0.45 à +0.45) ; largeur = X Blender (Z jeu, -0.25 à +0.25)

    # Quatre roulettes pivotantes (rayon 0.045 -> posent à z = 0 exact)
    for sx in (-1, 1):
        for sy in (-1, 1):
            with m.pose(at=(0.200 * sx, 0.380 * sy, 0.045), rot=(0, 90, 0)):
                m.cyl(0.045, 0.026, CAOUTCHOUC, at=(0, 0, -0.013), seg=8, b=0)
                m.cyl(0.020, 0.030, laiton, at=(0, 0, -0.015), seg=6, b=0)
            m.boite(0.034, 0.036, 0.075, laiton, at=(0.200 * sx, 0.380 * sy, 0.068), b=0, pied=True)

    # Quatre montants tubulaires en laiton + poignées de poussée aux extrémités (atteignent y = ±0.450, z = 0.950)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.cyl(0.016, 0.720, laiton, at=(0.215 * sx, 0.385 * sy, 0.135), seg=6, b=0)
            m.tube(
                [(0.215 * sx, 0.385 * sy, 0.850), (0.215 * sx, 0.435 * sy, 0.935)],
                0.015,
                laiton,
                pas=1,
                rond=5,
            )
    for sy in (-1, 1):
        m.cyl(0.015, 0.450, laiton, at=(-0.225, 0.435 * sy, 0.935), rot=(0, 90, 0), seg=6, b=0)

    # Deux plateaux en bois noyer (z = 0.21 et z = 0.72 ; largeur exacte ±0.250 = 0.50)
    for z_p in (0.200, 0.715):
        m.boite(0.500, 0.810, 0.034, bois, at=(0, 0, z_p), b=0.008, pied=True)
        # Galerie garde-corps laiton tout autour du plateau
        for sx in (-1, 1):
            m.boite(0.014, 0.780, 0.014, laiton, at=(0.225 * sx, 0, z_p + 0.092), b=0)
        for sy in (-1, 1):
            m.boite(0.450, 0.014, 0.014, laiton, at=(0, 0.385 * sy, z_p + 0.092), b=0)

    # Le dessus : seau à champagne sur son napperon, carafe de cristal, coupes, une serviette pliée. Tout reste sous 94 cm.
    nappe = Peinture(0xE9E0CC, usure=0.1)
    m.boite(0.330, 0.300, 0.006, nappe, at=(0.0, 0.200, 0.749), rot=(0, 0, 9), b=0, pied=True, sans="z-")
    m.tour([(0, 0), (0.062, 0), (0.070, 0.020), (0.092, 0.140), (0.104, 0.152), (0.084, 0.142), (0, 0.120)], ACIER, at=(0.010, 0.205, 0.754), seg=10, lisse=50)
    for sy in (-1, 1):
        m.tore(0.020, 0.005, laiton, at=(0.010, 0.205 + 0.098 * sy, 0.870), rot=(90, 0, 90), seg=6, rond=3)
    m.tour([(0.030, 0), (0.028, 0.040), (0.012, 0.070), (0.014, 0.112), (0, 0.113)], VERT, at=(0.016, 0.200, 0.822), rot=(14, 8, 0), seg=6, lisse=50)
    m.cyl(0.140, 0.012, laiton, at=(-0.010, -0.185, 0.749), r2=0.150, seg=14, b=0)
    m.tour([(0.038, 0), (0.046, 0.045), (0.017, 0.095), (0.024, 0.135), (0, 0.130)], verre, at=(-0.070, -0.185, 0.759), seg=8, lisse=50)
    m.boule(0.015, verre, at=(-0.070, -0.185, 0.905), seg=5)
    for dx, dy in ((0.060, -0.075), (0.075, 0.020), (0.030, 0.085)):
        m.tour([(0.022, 0), (0.004, 0.006), (0.004, 0.048), (0.032, 0.078), (0, 0.060)], verre, at=(-0.010 + dx, -0.185 + dy, 0.759), seg=6, lisse=50)
    # En bas, deux boîtes à cigares et des assiettes.
    m.boite(0.200, 0.150, 0.075, bois, at=(0.0, -0.220, 0.234), b=0.006, pied=True)
    m.boite(0.204, 0.020, 0.010, laiton, at=(0.0, -0.220, 0.312), b=0)
    m.cyl(0.100, 0.040, nappe, at=(0.0, 0.190, 0.234), r2=0.118, seg=10, b=0)
