"""Métro : caisson lumineux suspendu, à deux faces. Pastilles des deux lignes, flèche, pictogrammes, sans aucun nom."""

from tripot.forme import Peinture

TAILLE = (3.2, 0.21, 3.4)
TRIANGLES = 560


def construire(m):
    m.sol = False
    cadre, encre = Peinture(0x3C4650, usure=0.1), Peinture(0x1C2A3A, usure=0)
    fond = Peinture(0xEAF2F7, lueur=0.8, usure=0)
    m.boite(0.18, 3.2, 0.62, cadre, at=(0, 0, 0), b=0.015, pied=True)
    for y in (-1.25, 1.25):
        m.boite(0.04, 0.04, 2.8, cadre, at=(0, y, 0.60), b=0, pied=True, sans="z- z+")
    for cote in (0, 180):
        with m.pose(rot=(0, 0, cote)):
            m.boite(0.01, 3.04, 0.48, fond, at=(0.093, 0, 0.31), b=0, sans="x-")
            X = 0.100
            for y, c in ((1.22, 0x2563A8), (0.76, 0xD4622A)):
                m.cyl(0.17, 0.008, Peinture(c, usure=0), at=(X, y, 0.31), rot=(0, 90, 0), seg=14, b=0)
                m.boite(0.004, 0.05, 0.16, Peinture(0xFFFFFF, lueur=0.8, usure=0), at=(X + 0.010, y, 0.31), b=0, sans="x-")
            # Rame, escalier, flèche.
            m.boite(0.006, 0.46, 0.24, encre, at=(X, 0.10, 0.33), b=0, sans="x-")
            for y in (0.22, 0.10, -0.02):
                m.boite(0.004, 0.08, 0.09, fond, at=(X + 0.005, y, 0.36), b=0, sans="x-")
            for k in range(4):
                m.boite(0.006, 0.10, 0.06 + 0.06 * k, encre, at=(X, -0.42 - 0.10 * k, 0.17), b=0, pied=True, sans="x-")
            m.boite(0.006, 0.34, 0.07, encre, at=(X, -1.10, 0.31), b=0, sans="x-")
            m.plaque([(-1.22, 0.15), (-1.42, 0.31), (-1.22, 0.47)][::-1], 0.006, encre, at=(X - 0.003, 0, 0), rot=(90, 0, 90), b=0)
