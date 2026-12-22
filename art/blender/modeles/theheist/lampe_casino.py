"""Plafonnier du casino : coupelle de verre dans un cercle de laiton. Origine : le bas du verre. `entiere`, `cassee`."""

import math

from tripot.couleurs import AMPOULE, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 700


def noeuds():
    out = {}
    verre = Peinture(0xE9E1CF, brille=1, usure=0)
    for nom in ("entiere", "cassee"):
        m = out[nom] = Modele(ombre=0.2, sol=False)
        m.tour([(0, 0.13), (0.10, 0.13), (0.27, 0.10, 0.02), (0.305, 0.075, 0.01), (0.285, 0.055, 0.01), (0, 0.06)][::-1], LAITON, seg=16)
        m.cyl(0.10, 0.03, LAITON, at=(0, 0, 0.125), seg=14)
        m.cyl(0.018, 0.12, LAITON, at=(0, 0, 0.15), seg=8)
        if nom == "entiere":
            m.boule(0.26, AMPOULE.avec(lueur=1.8), at=(0, 0, 0.065), ech=(1, 1, 0.25), seg=14, coupe=(-1, 0))
        else:
            m.cyl(0.035, 0.05, Peinture(0x8A7A55, usure=0.3), at=(0, 0, 0.015), seg=8)
            for i in range(9):
                a, h = math.tau * i / 9, (0.09, 0.05, 0.12, 0.04, 0.08, 0.10, 0.03, 0.07, 0.11)[i]
                m.plaque([(-0.08, 0), (0.08, 0), (0.02, h), (-0.03, h * 0.5)], 0.004, verre, at=(0.265 * math.cos(a), 0.265 * math.sin(a), 0.065), rot=(-115, 0, math.degrees(a) - 90), b=0)
    return out
