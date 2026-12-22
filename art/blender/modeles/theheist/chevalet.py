"""Chevalet de trottoir en bois et ardoise, double face, charnières en laiton."""

from tripot.couleurs import BOIS, BOIS_SOMBRE, CREME, LAITON
from tripot.forme import Peinture

TAILLE = (0.60, 0.50, 1.00)
TRIANGLES = 900


def construire(m):
    ardoise = Peinture(0x2F353A, usure=0.2)
    craie = Peinture(0xE8E2D4, usure=0.05)
    cadre = BOIS_SOMBRE
    bord = BOIS

    # Panneaux inclinés à 11.2° : bas des montants à x = ±0.232, patins atteignent exactement ±0.250 (0.50 m).
    for s in (1, -1):
        with m.pose(at=(0.115 * s, 0, 0.505), rot=(0, -11.2 * s, 0)):
            for y in (-0.272, 0.272):
                m.boite(0.036, 0.056, 0.990, cadre, at=(0, y, 0), b=0.006)
            m.boite(0.038, 0.500, 0.058, cadre, at=(0, 0, 0.448), b=0.006)
            m.boite(0.038, 0.500, 0.054, cadre, at=(0, 0, -0.335), b=0.006)
            m.boite(0.020, 0.495, 0.735, ardoise, at=(0, 0, 0.056), b=0)
            m.boite(0.034, 0.470, 0.022, bord, at=(0.018 * s, 0, -0.305), b=0)
            # Titre et 3 lignes de menu à la craie (nettement en relief devant l'ardoise)
            m.boite(0.010, 0.340, 0.034, craie, at=(0.015 * s, 0, 0.300), b=0)
            for k, w in enumerate((0.36, 0.28, 0.32)):
                m.boite(0.010, w, 0.016, CREME, at=(0.015 * s, -0.02 * (k % 2), 0.155 - k * 0.115), b=0)

    # Patins caoutchouc au sol (x = ±0.228 ± 0.022 = ±0.250 -> 0.50 exact ; y = ±0.271 ± 0.029 = ±0.300 -> 0.60 exact)
    for sx in (1, -1):
        for sy in (-1, 1):
            m.boite(0.044, 0.058, 0.028, Peinture(0x2A2A2E, usure=0.3), at=(0.228 * sx, 0.271 * sy, 0), b=0, pied=True)

    # Charnières en laiton au faîte (haut exact = 1.000)
    for y in (-0.19, 0.19):
        m.cyl(0.014, 0.068, LAITON, at=(0, y - 0.034, 0.986), rot=(-90, 0, 0), seg=8, b=0)

    # Compas latéraux en laiton
    for sy in (-1, 1):
        m.boite(0.290, 0.010, 0.016, LAITON, at=(0, 0.278 * sy, 0.345), b=0)
