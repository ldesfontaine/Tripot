"""Casino : mur du bar, étagères rétroéclairées, bouteilles et verres. Dos contre le mur, au-dessus de 1 m."""

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (3.8, 0.34, 2.0)
TRIANGLES = 1500


def construire(m):
    m.sol = False
    acajou = Peinture(0x5A3324, usure=0.15)
    X = -0.17
    m.boite(0.04, 3.8, 2.0, acajou, at=(X + 0.02, 0, 0), b=0, pied=True, sans="x-")
    m.boite(0.02, 3.4, 1.62, Peinture(0xE8A850, lueur=0.6, usure=0), at=(X + 0.048, 0, 0.16), b=0, pied=True, sans="x- y- y+ z- z+")
    for y in (-1.8, -0.6, 0.6, 1.8):
        m.boite(0.30, 0.11, 1.86, acajou, at=(X + 0.15, y, 0), b=0, pied=True, sans="x- z-")
    m.boite(0.34, 3.8, 0.14, acajou, at=(0, 0, 1.86), b=0, pied=True, sans="x-")
    m.boite(0.02, 3.8, 0.03, LAITON, at=(0.165, 0, 1.87), b=0, pied=True, sans="x- y- y+")
    verres = [Peinture(c, brille=1, usure=0) for c in (0x2F5B3C, 0x8C3A24, 0xC98A34, 0x3A4F6B, 0xD8D2C0, 0x5B2430)]
    for k in range(3):
        z = 0.12 + k * 0.56
        m.boite(0.26, 3.5, 0.04, LAITON if k else acajou, at=(X + 0.15, 0, z), b=0, sans="x-")
        for i in range(14):
            if i % 5 == 4:
                continue
            y = -1.62 + i * 0.249
            n = (i * 5 + k * 3) % 6
            if k == 2 and i % 2:
                # Verres retournés, en haut.
                m.tour([(0.045, z + 0.02), (0.052, z + 0.15), (0, z + 0.15)], verres[4], at=(X + 0.16, y, 0), seg=6, lisse=60, ouvert=True)
                continue
            h = 0.30 + 0.05 * (n % 3)
            m.tour([(0.050, z + 0.02), (0.050, z + h * 0.62), (0.018, z + h * 0.80), (0.018, z + h), (0, z + h)], verres[n], at=(X + 0.16 + 0.03 * (i % 2), y, 0), seg=6, lisse=60, ouvert=True)
