"""Lanterne murale de la rue : potence et cage de fer. Origine : le bas de l'ampoule. `entiere`, `cassee`."""

import math

from tripot.couleurs import AMPOULE
from tripot.forme import Modele, Peinture

TRIANGLES = 420


def noeuds():
    out = {}
    fer, verre = Peinture(0x2E3237, usure=0.4), Peinture(0xDDE9E6, brille=1, usure=0)
    for nom in ("entiere", "cassee"):
        m = out[nom] = Modele(ombre=0.15, sol=False)
        m.boite(0.24, 0.24, 0.035, fer, at=(0, 0, 0.215), b=0.006)
        m.boite(0.28, 0.28, 0.085, fer, at=(0, 0, 0.228), b=0.006, haut=(0.3, 0.3), pied=True)
        m.boite(0.20, 0.20, 0.03, fer, at=(0, 0, -0.045), b=0.006)
        for a in (1, -1):
            for b in (1, -1):
                m.boite(0.018, 0.018, 0.25, fer, at=(0.088 * a, 0.088 * b, 0.08), b=0)
        m.tube([(-0.35, 0, 0.12), (-0.22, 0, 0.34), (0, 0, 0.36), (0, 0, 0.30)], 0.013, fer, pas=6, rond=5)
        m.boite(0.03, 0.09, 0.30, fer, at=(-0.345, 0, 0.16), b=0.006)
        if nom == "entiere":
            m.boite(0.15, 0.15, 0.20, AMPOULE.avec(lueur=2.0), at=(0, 0, 0.085), b=0.02)
        else:
            m.cyl(0.03, 0.05, Peinture(0x8A7A55, usure=0.3), at=(0, 0, 0.15), seg=8)
            for i, h in enumerate((0.07, 0.11, 0.05, 0.09)):
                a = math.pi / 2 * i
                m.plaque([(-0.07, 0), (0.07, 0), (0.05, h * 0.6), (0.01, h), (-0.03, h * 0.4)], 0.004, verre, at=(0.078 * math.cos(a), 0.078 * math.sin(a), -0.03), rot=(90, 0, 90 + 90 * i), b=0)
    return out
