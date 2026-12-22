"""Chaise de casino : bois noyer, sabots laiton, assise et dossier médaillon en velours cramoisi."""

from tripot.couleurs import BOIS_SOMBRE, LAITON
from tripot.forme import Peinture

TAILLE = (0.50, 0.50, 0.95)
TRIANGLES = 900


def construire(m):
    bois = BOIS_SOMBRE
    velours = Peinture(0x8C232A, usure=0.1)
    velours_sombre = Peinture(0x6D1A20, usure=0.1)

    # Quatre pieds fuselés avec sabots laiton (posent à z = 0, emprise 0.50 × 0.50 exacte)
    for sx, x_bas, x_haut in ((1, 0.224, 0.198), (-1, -0.226, -0.195)):
        for sy in (-1, 1):
            y_bas, y_haut = 0.224 * sy, 0.200 * sy
            # Sabot en laiton au sol
            m.cyl(0.022, 0.055, LAITON, at=(x_bas, y_bas, 0.000), r2=0.024, seg=8, b=0)
            # Pied bois montant jusqu'à la ceinture d'assise (z = 0.43)
            m.tube([(x_bas, y_bas, 0.048), (x_haut, y_haut, 0.440)], lambda t: 0.022 + 0.006 * t, bois, pas=2, rond=6)

    # Entretoises reliant les pieds (donne de la tenue à la silhouette)
    for sy in (-1, 1):
        m.boite(0.400, 0.024, 0.024, bois, at=(0, 0.212 * sy, 0.170), b=0)
    m.boite(0.024, 0.420, 0.024, bois, at=(-0.030, 0, 0.170), b=0)

    # Ceinture d'assise en bois mouluré (z = 0.405 à 0.465)
    m.boite(0.455, 0.465, 0.062, bois, at=(0.005, 0, 0.405), b=0.010, pied=True)
    # Coussin d'assise rembourré en velours cramoisi (z = 0.455 à 0.525)
    m.boite(0.445, 0.455, 0.072, velours, at=(0.012, 0, 0.455), b=0.024, pied=True)
    # Filet laiton discret sous le coussin
    m.boite(0.462, 0.472, 0.014, LAITON, at=(0.005, 0, 0.456), b=0)

    # Montants arrière du dossier légèrement inclinés vers -X (atteignent x = -0.250 et z = 0.950)
    for sy in (-1, 1):
        m.tube(
            [(-0.195, 0.200 * sy, 0.435), (-0.215, 0.202 * sy, 0.690), (-0.228, 0.192 * sy, 0.900)],
            0.022,
            bois,
            pas=3,
            rond=6,
        )
    # Traverses haute (courbée vers le haut à z = 0.950) et basse du dossier
    m.boite(0.044, 0.415, 0.048, bois, at=(-0.205, 0, 0.565), rot=(0, -6, 0), b=0.008)
    m.boite(0.046, 0.415, 0.058, bois, at=(-0.228, 0, 0.916), rot=(0, -6, 0), b=0.012)
    # Couronnement laiton centré au sommet du dossier (haut exact = 0.950)
    m.boite(0.040, 0.180, 0.026, LAITON, at=(-0.228, 0, 0.937), rot=(0, -6, 0), b=0)

    # Panneau de dossier rembourré en velours (avant cramoisi, dos cramoisi sombre)
    m.boite(0.046, 0.355, 0.320, velours, at=(-0.212, 0, 0.742), rot=(0, -6, 0), b=0.014)
    m.boite(0.016, 0.325, 0.290, velours_sombre, at=(-0.234, 0, 0.742), rot=(0, -6, 0), b=0)
    # Patin avant à x = +0.250 pour que l'emprise soit exacte 0.50 × 0.50
    m.boite(0.024, 0.390, 0.022, LAITON, at=(0.238, 0, 0.456), b=0)
