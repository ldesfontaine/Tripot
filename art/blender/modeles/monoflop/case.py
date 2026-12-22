"""Case ronde : mur de bois, haut toit de paille en couches, flèche au sommet."""

import math

from tripot.forme import Peinture

HAUTEUR, RAYON = (0.43, 0.45), 0.24
TRIANGLES = 700
OMBRE = 0.12


def construire(m):
    paille, claire = Peinture(0xC98F45, usure=0, bas=0x94602B), Peinture(0xDDAA5C, usure=0, bas=0xA86F34)
    m.tour([(0.172, 0), (0.172, 0.014), (0.150, 0.016)], Peinture(0xB9A58A, usure=0), seg=16, ouvert=True)
    m.tour([(0.140, 0.012), (0.145, 0.120)], Peinture(0xD9B98A, usure=0, bas=0x9C7447), seg=16, ouvert=True)
    for i in range(7):
        a = math.radians(48 + 44 * i)
        m.boite(0.014, 0.020, 0.108, Peinture(0x7A4A2C, usure=0.2), at=(0.145 * math.cos(a), 0.145 * math.sin(a), 0.064), rot=(0, 0, math.degrees(a)), b=0)
    # Quatre couches de paille, chacune déborde de la suivante.
    for i, (r, z, r2, z2) in enumerate(((0.212, 0.092, 0.150, 0.198), (0.166, 0.176, 0.104, 0.272), (0.118, 0.254, 0.060, 0.338), (0.072, 0.322, 0.014, 0.402))):
        m.tour([(r * 0.80, z + 0.012), (r, z), (r * 0.99, z + 0.016), (r2, z2)], claire if i % 2 else paille, seg=18 - 2 * i, lisse=40, ouvert=True)
    # Porte basse entre deux poteaux, seuil.
    m.boite(0.030, 0.066, 0.090, Peinture(0x33201C, usure=0), at=(0.134, 0, 0.012), b=0, pied=True)
    for s in (1, -1):
        m.boite(0.018, 0.016, 0.104, Peinture(0x8E3B2C, usure=0.2), at=(0.150, 0.041 * s, 0.012), b=0, pied=True)
    m.boite(0.044, 0.090, 0.012, Peinture(0x9C8468, usure=0.2), at=(0.176, 0, 0), b=0, pied=True)
    m.tour([(0, 0.390), (0.012, 0.392), (0.006, 0.408), (0.013, 0.420), (0, 0.442)], Peinture(0x6B3F28, usure=0), seg=6)
