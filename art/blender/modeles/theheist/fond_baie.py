"""Casino, à l'étage : haute baie sur la nuit, rideaux bordeaux retenus, applique de chaque côté. Dos contre le mur."""

import math

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (3.79, 0.24, 2.2)
TRIANGLES = 800


def construire(m):
    m.sol = False
    noyer = Peinture(0x4A3024, usure=0.1)
    velours, ombre = Peinture(0x6A2028, usure=0, bas=0x4A181D), Peinture(0x54191F, usure=0, bas=0x3A1216)
    X = -0.12
    m.boite(0.05, 2.7, 2.1, noyer, at=(X + 0.025, 0, 0), b=0, pied=True, sans="x-")
    m.boite(0.02, 2.4, 1.95, Peinture(0x1B2C48, lueur=0.5, usure=0), at=(X + 0.058, 0, 0.07), b=0, pied=True, sans="x- y- y+ z- z+")
    # Quelques toits et fenêtres au loin.
    for y, l, h in ((-0.85, 0.55, 0.62), (-0.25, 0.50, 0.42), (0.35, 0.62, 0.78), (0.95, 0.45, 0.50)):
        m.boite(0.01, l, h, Peinture(0x0D1524, usure=0), at=(X + 0.072, y, 0.07), b=0, pied=True, sans="x- y- y+ z-")
        m.boite(0.01, 0.06, 0.08, Peinture(0xFFD79A, lueur=0.9, usure=0), at=(X + 0.080, y + l * 0.15, h * 0.72), b=0, sans="x- y- y+ z- z+")
    for y in (-0.6, 0.0, 0.6):
        m.boite(0.03, 0.05, 1.95, noyer, at=(X + 0.09, y, 0.07), b=0, pied=True, sans="x- z- z+")
    m.boite(0.03, 2.4, 0.05, noyer, at=(X + 0.09, 0, 1.45), b=0, sans="x- y- y+")
    # Rideaux : des plis verticaux, serrés par une embrasse.
    for s in (1, -1):
        for i in range(6):
            y0 = 0.62 + i * 0.145
            y1 = 1.12 + i * 0.062
            pts = [(X + 0.13, s * y0, 2.05), (X + 0.13, s * (y0 * 0.45 + y1 * 0.55), 1.25), (X + 0.12, s * y1, 0.72), (X + 0.13, s * (y1 * 0.8 + y0 * 0.24), 0.02)]
            m.tube(pts, lambda t: 0.076 - 0.034 * math.sin(math.pi * min(1, t * 1.25)) ** 3, velours if i % 2 else ombre, pas=5, rond=4)
        m.boite(0.17, 0.44, 0.07, LAITON, at=(X + 0.115, s * 1.28, 0.74), b=0)
        # Applique : platine, bras, globe.
        m.boite(0.03, 0.09, 0.34, LAITON, at=(X + 0.015, s * 1.82, 0.86), b=0, sans="x-")
        m.boite(0.14, 0.03, 0.03, LAITON, at=(X + 0.09, s * 1.82, 0.92), b=0, sans="x-")
        m.boule(0.075, Peinture(0xFFE2A0, lueur=1.9, usure=0), at=(X + 0.165, s * 1.82, 1.02), seg=8)
    m.boite(0.24, 2.9, 0.24, velours, at=(X + 0.12, 0, 1.96), b=0, pied=True, sans="x-")
    m.boite(0.03, 2.94, 0.05, LAITON, at=(X + 0.225, 0, 1.98), b=0, pied=True, sans="x- y- y+")
