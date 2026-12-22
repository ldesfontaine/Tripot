"""Auvent de boutique rayé avec lambrequin, coffre d'enroulement et bras articulés en fonte."""

from tripot.couleurs import CREME, FONTE, LAITON
from tripot.forme import Peinture

TAILLE = (3.00, 1.20, 0.70)
TRIANGLES = 900


def construire(m):
    rayure = Peinture(0xB84336, usure=0.2)
    toile_claire = CREME
    barre = FONTE

    # Coffre mural arrière (x = -0.600 à -0.450, haut exact z = 0.700 ; aucune coplanarité avec la toile)
    m.boite(0.150, 2.900, 0.165, barre, at=(-0.525, 0, 0.535), b=0.012, pied=True)
    for sy in (-1, 1):
        m.boite(0.165, 0.052, 0.195, LAITON, at=(-0.520, 1.474 * sy, 0.505), b=0, pied=True)

    # Toile inclinée en 8 bandes larges alternées (pente 21.5°, x de -0.46 à +0.58)
    n = 8
    w_bande = 2.940 / n
    with m.pose(at=(0.060, 0, 0.435), rot=(0, 21.5, 0)):
        for i in range(n):
            y = -1.470 + (i + 0.5) * w_bande
            m.boite(1.120, w_bande - 0.006, 0.036, rayure if i % 2 == 0 else toile_claire, at=(0, y, 0), b=0)
        m.cyl(0.024, 2.960, barre, at=(0.545, -1.480, -0.022), rot=(-90, 0, 0), seg=8, b=0)

    # Lambrequin avant vertical (z = 0.024 à 0.220) + galon bas séparé (z = 0.000 à 0.024, zéro recouvrement !)
    for i in range(n):
        y = -1.470 + (i + 0.5) * w_bande
        m.boite(0.022, w_bande - 0.006, 0.196, rayure if i % 2 == 0 else toile_claire, at=(0.589, y, 0.024), b=0, pied=True)
    m.boite(0.028, 2.940, 0.024, toile_claire, at=(0.586, 0, 0.000), b=0.004, pied=True)

    # Bras articulés et joues latérales nettement SOUS la toile (aucun croisement avec les rayures)
    for sy in (-1, 1):
        m.boite(1.020, 0.028, 0.030, barre, at=(0.010, 1.320 * sy, 0.245), rot=(0, 4.5, 0), b=0)
        m.boite(0.060, 0.045, 0.140, barre, at=(-0.555, 1.320 * sy, 0.275), b=0)
        m.cyl(0.022, 0.048, LAITON, at=(-0.010, 1.320 * sy, 0.222), seg=8, b=0)
        # Joue latérale rouge bien rentrée sous la toile (y = ±1.445, haut sous le pan incliné)
        m.boite(0.960, 0.020, 0.105, rayure, at=(0.030, 1.445 * sy, 0.345), rot=(0, 21.5, 0), b=0)
