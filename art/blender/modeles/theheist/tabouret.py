"""Tabouret de bar : assise ronde rembourrée, quatre pieds en bois, repose-pieds."""

import math

from tripot.couleurs import ACIER, BOIS, LAITON
from tripot.forme import Peinture

TAILLE = (0.40, 0.40, 0.75)
TRIANGLES = 900


def construire(m):
    cuir = Peinture(0x9C3F31, usure=0.25)
    m.tour([(0, 0.655), (0.186, 0.655), (0.196, 0.700, 0.035), (0.13, 0.742), (0, 0.750)], cuir, seg=18, lisse=60)
    m.tour([(0.160, 0.625), (0.200, 0.630), (0.200, 0.662), (0.160, 0.668)], BOIS, seg=18)
    m.boule(0.012, LAITON, at=(0, 0, 0.748), ech=(1, 1, 0.5), seg=8)
    for i in range(4):
        a = math.radians(45 + 90 * i)
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.118 * c, 0.118 * s, 0.645), (0.180 * c, 0.180 * s, 0.004)], lambda t: 0.022 - 0.005 * t, BOIS, pas=1, rond=6)
        m.tour([(0.0195, 0), (0.0205, 0.024)], LAITON, at=(0.179 * c, 0.179 * s, 0), seg=6)
    m.tore(0.160, 0.009, ACIER, at=(0, 0, 0.230), seg=18, rond=5)
    for i in range(2):
        m.tube([(0.130 * math.cos(a), 0.130 * math.sin(a), 0.47) for a in (math.radians(45 + 90 * i), math.radians(225 + 90 * i))], 0.009, BOIS, pas=1, rond=5)
