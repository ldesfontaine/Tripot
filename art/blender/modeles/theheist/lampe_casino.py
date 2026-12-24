"""Suspension du casino : une cloche de verre ambré sertie de laiton, l'opale dessous, un rang de perles au bord. Origine : le bas du verre. `entiere`, `cassee`."""

import math

from tripot.couleurs import AMPOULE, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 700
CLOCHE = [(0.352, 0.012), (0.338, 0.075), (0.250, 0.160), (0.075, 0.216)]


def noeuds():
    out = {}
    verre, ambre = Peinture(0xE9E1CF, brille=1, usure=0), Peinture(0xB9601F, lueur=0.42, usure=0)
    for nom in ("entiere", "cassee"):
        m = out[nom] = Modele(ombre=0.2, sol=False)
        m.tour([(0.330, 0.0), (0.362, 0.0), (0.362, 0.022)], LAITON, seg=16)
        m.tour([(0.085, 0.208), (0.090, 0.224), (0.030, 0.255), (0.018, 0.27)], LAITON, seg=8)
        m.cyl(0.018, 0.04, LAITON, at=(0, 0, 0.262), seg=5)
        # Six côtes tiennent les verres.
        for i in range(6):
            a = math.tau * i / 6
            for (r0, z0), (r1, z1) in zip(CLOCHE, CLOCHE[1:]):
                l = math.hypot(r1 - r0, z1 - z0)
                r, z = (r0 + r1) / 2, (z0 + z1) / 2
                m.boite(l * 1.06, 0.016, 0.010, LAITON, at=(r * math.cos(a), r * math.sin(a), z), rot=(0, math.degrees(math.atan2(z1 - z0, r0 - r1)), math.degrees(a)), b=0)
        if nom == "entiere":
            m.tour(CLOCHE, ambre, seg=12, lisse=70, ouvert=True)
            m.boule(0.31, AMPOULE.avec(lueur=1.8), at=(0, 0, 0.012), ech=(1, 1, 0.14), seg=10, coupe=(-1, 0))
        else:
            m.cyl(0.035, 0.05, Peinture(0x8A7A55, usure=0.3), at=(0, 0, 0.13), seg=8)
            for i in range(9):
                a, h = math.tau * i / 9, (0.09, 0.05, 0.12, 0.04, 0.08, 0.10, 0.03, 0.07, 0.11)[i]
                m.plaque([(-0.08, 0), (0.08, 0), (0.02, h), (-0.03, h * 0.5)], 0.004, verre, at=(0.33 * math.cos(a), 0.33 * math.sin(a), 0.02), rot=(-105, 0, math.degrees(a) - 90))
    return out
