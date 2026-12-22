"""Socle de la rue : la vitrine du collier, emprise 1,20 × 0,60 × 1,10 m. `plein`, `vide` (vitre forcée, buste nu et renversé)."""

import math

from tripot.cibles import CLAIR, EMERAUDE, VELOURS, buste
from tripot.couleurs import AMPOULE, FONTE, LAITON
from tripot.forme import Modele, Peinture

TAILLE = (1.20, 0.60, 1.10)
TRIANGLES = 1800
MARBRE = Peinture(0x2F4A42, brille=0.4, usure=0.35)
VERRE = Peinture(0xCFE6EC, brille=1, usure=0)


def meuble(m, plein):
    m.boite(0.52, 1.12, 0.06, FONTE, b=0, pied=True)
    m.boite(0.56, 1.16, 0.52, MARBRE, at=(0, 0, 0.05), b=0.014, pied=True)
    for z in (0.09, 0.53):
        m.boite(0.585, 1.185, 0.024, LAITON, at=(0, 0, z), b=0.005)
    m.boite(0.60, 1.20, 0.06, MARBRE, at=(0, 0, 0.57), b=0.012, pied=True)
    m.boite(0.54, 1.12, 0.014, VELOURS, at=(0, 0, 0.628), b=0, pied=True)
    m.boite(0.012, 0.44, 0.15, LAITON, at=(0.284, 0, 0.31), b=0.004)
    for z, l in ((0.345, 0.30), (0.31, 0.30), (0.275, 0.18)):
        m.boite(0.006, l, 0.010, FONTE, at=(0.291, 0, z), b=0, sans="x-")
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.boite(0.022, 0.022, 0.43, LAITON, at=(0.275 * sx, 0.575 * sy, 0.63), b=0, pied=True)
        m.boite(0.026, 1.17, 0.022, LAITON, at=(0.275 * sx, 0, 1.050), b=0.004)
    m.boite(0.60, 1.20, 0.040, MARBRE, at=(0, 0, 1.060), b=0.010, pied=True)
    for x in (0.16, -0.16):
        m.boite(0.05, 0.90, 0.014, AMPOULE if plein else Peinture(0x6A6458, usure=0), at=(x, 0, 1.055), b=0)
    if plein:
        # Les vitres se devinent à deux reflets.
        for y, l in ((0.42, 0.30), (0.35, 0.17)):
            m.boite(0.002, 0.014, l, VERRE, at=(0.276, y, 0.85), rot=(24, 0, 0), b=0)


def noeuds():
    p, v = Modele(), Modele()
    meuble(p, True)
    with p.pose((0, 0, 0.642), ech=1.12):
        buste(p)
    for y in (0.36, -0.36):
        p.boite(0.12, 0.16, 0.05, CLAIR, at=(0.04, y, 0.640), b=0.006, pied=True)
        for d in (0.035, -0.035):
            p.boule(0.015, EMERAUDE, at=(0.05, y + d, 0.706), seg=6)
    meuble(v, False)
    with v.pose((0.02, -0.02, 0.735), (0, 84, 38)):
        buste(v, vrai=False)
    v.boite(0.12, 0.16, 0.05, CLAIR, at=(0.10, 0.40, 0.640), rot=(0, 0, 30), b=0.006, pied=True)
    for x, y, a, r in ((0.20, 0.24, 20, 0.05), (0.16, 0.05, 70, 0.035), (0.20, -0.34, 130, 0.06), (0.05, 0.30, 200, 0.03)):
        # Éclats de verre sur le velours.
        v.plaque([(r * k * math.cos(math.radians(a + t)), r * k * math.sin(math.radians(a + t))) for t, k in ((0, 1), (110, 0.8), (230, 1))], 0.005, VERRE, at=(x, y, 0.643), b=0)
    return {"plein": p, "vide": v}
