"""Chariot de service de casino : allongé sur X jeu (Y Blender), châssis laiton, plateaux noyer, seau à glace."""

from tripot.couleurs import ACIER, BOIS_SOMBRE, CAOUTCHOUC, LAITON, VERT
from tripot.forme import Peinture

TAILLE = (0.90, 0.50, 0.95)
TRIANGLES = 900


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

    # Garniture lisible sur le plateau supérieur : seau à glace + bouteille + 3 verres sur plateau
    # Seau à glace argenté + col de bouteille verte côté +Y (reste sous z = 0.945)
    m.cyl(0.088, 0.155, ACIER, at=(0.010, 0.185, 0.748), r2=0.105, seg=8, b=0)
    m.cyl(0.036, 0.115, VERT, at=(0.020, 0.195, 0.825), r2=0.018, rot=(14, 8, 0), seg=6, b=0)
    # Petit plateau rond avec 3 verres côté -Y
    m.cyl(0.145, 0.012, laiton, at=(-0.010, -0.175, 0.748), seg=8, b=0)
    for dx, dy in ((0.055, -0.035), (-0.050, -0.045), (0.005, 0.060)):
        m.cyl(0.024, 0.078, verre, at=(-0.010 + dx, -0.175 + dy, 0.758), r2=0.028, seg=6, b=0)
