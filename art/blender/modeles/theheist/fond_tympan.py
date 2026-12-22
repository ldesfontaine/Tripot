"""Métro : mur du fond de la voûte, au-dessus de 4,6 m. Carreaux clairs, grille d'aération, frise de la ligne."""

import math

from tripot.forme import Peinture

TAILLE = (18.9, 0.24, 3.45)
TRIANGLES = 330


def construire(m):
    m.sol = False
    n = 18
    arc = [(9.45 * math.copysign(abs(math.cos(math.pi * i / n)) ** 0.55, math.cos(math.pi * i / n)), 3.45 * abs(math.sin(math.pi * i / n)) ** 0.55) for i in range(n + 1)]
    m.plaque(arc, 0.10, Peinture(0xC4CDD3, usure=0), at=(-0.12, 0, 0), rot=(90, 0, 90), b=0)
    m.boite(0.05, 16.0, 0.10, Peinture(0x2563A8, usure=0), at=(0.0, 0, 0.62), b=0, sans="x-")
    m.boite(0.05, 16.0, 0.10, Peinture(0xD4622A, usure=0), at=(0.0, 0, 0.79), b=0, sans="x-")
    # Ventilateur derrière sa grille ronde.
    m.cyl(1.0, 0.10, Peinture(0x4A5662, usure=0.1), at=(-0.02, 0, 2.12), rot=(0, 90, 0), seg=18, b=0)
    m.cyl(0.86, 0.02, Peinture(0x171C21, usure=0), at=(0.075, 0, 2.12), rot=(0, 90, 0), seg=18, b=0)
    for k in range(4):
        m.boite(0.02, 1.68, 0.14, Peinture(0x323B44, usure=0), at=(0.095, 0, 2.12), rot=(45 * k + 10, 0, 0), b=0, sans="x-")
    m.cyl(0.18, 0.03, Peinture(0x6C7378, usure=0), at=(0.09, 0, 2.12), rot=(0, 90, 0), seg=10, b=0)
