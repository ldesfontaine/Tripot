"""Auvent de boutique rayé avec lambrequin, coffre d'enroulement et bras articulés en fonte."""

from tripot.couleurs import CREME, FONTE, LAITON
from tripot.forme import Peinture

TAILLE = (3.00, 1.20, 0.70)
TRIANGLES = 900


def construire(m):
    rayure = Peinture(0xB84336, usure=0.2)
    toile_claire = CREME
    barre = FONTE

    # Coffre mural arrière (x = -0.600 à -0.450, haut à z = 0.700)
    m.boite(0.150, 3.000, 0.165, barre, at=(-0.525, 0, 0.535), b=0.012, pied=True)
    for sy in (-1, 1):
        m.boite(0.165, 0.055, 0.195, LAITON, at=(-0.520, 1.472 * sy, 0.520), b=0, pied=True)

    # Toile inclinée en 8 bandes larges alternées (pente 21.5°)
    n = 8
    w_bande = 2.940 / n
    with m.pose(at=(0.045, 0, 0.440), rot=(0, 21.5, 0)):
        for i in range(n):
            y = -1.470 + (i + 0.5) * w_bande
            m.boite(1.160, w_bande - 0.004, 0.034, rayure if i % 2 == 0 else toile_claire, at=(0, y, 0), b=0)
        # Barre de charge avant
        m.cyl(0.024, 2.960, barre, at=(0.560, -1.480, -0.018), rot=(-90, 0, 0), seg=8, b=0)

    # Lambrequin avant vertical (descend à z = 0.000, atteint x = +0.600)
    for i in range(n):
        y = -1.470 + (i + 0.5) * w_bande
        m.boite(0.022, w_bande - 0.004, 0.215, rayure if i % 2 == 0 else toile_claire, at=(0.589, y, 0.000), b=0, pied=True)
    m.boite(0.026, 2.940, 0.024, toile_claire, at=(0.587, 0, 0.000), b=0.004, pied=True)

    # Joues latérales et bras articulés sous la toile
    for sy in (-1, 1):
        m.boite(1.060, 0.028, 0.030, barre, at=(0.000, 1.320 * sy, 0.255), rot=(0, 4.5, 0), b=0)
        m.boite(0.060, 0.045, 0.140, barre, at=(-0.555, 1.320 * sy, 0.280), b=0)
        m.cyl(0.022, 0.048, LAITON, at=(-0.020, 1.320 * sy, 0.232), seg=8, b=0)
        m.boite(1.060, 0.022, 0.145, rayure, at=(0.020, 1.460 * sy, 0.365), rot=(0, 18, 0), b=0.005)
