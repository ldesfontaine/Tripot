"""Casino : la grande verrière, éteinte par la nuit. Éventails de laiton, cadre mouluré, quelques étoiles."""

import math

from tripot.couleurs import LAITON
from tripot.forme import Peinture

TAILLE = (22.4, 15.18, 0.40)
TRIANGLES = 1800


def construire(m):
    m.sol = False
    noyer, creme = Peinture(0x4A3024, usure=0.15), Peinture(0xCBBBA0, usure=0)
    nuit = [Peinture(c, lueur=0.42, usure=0) for c in (0x1B2C48, 0x22385A, 0x18263F)]
    lx, ly = 13.4, 20.6
    # Vitrages par travées, trois bleus, comme un ciel qu'on devine.
    nx, ny = 4, 6
    for i in range(nx):
        for j in range(ny):
            m.boite(lx / nx, ly / ny, 0.03, nuit[(i * 2 + j) % 3], at=((i + 0.5 - nx / 2) * lx / nx, (j + 0.5 - ny / 2) * ly / ny, 0.36), b=0, pied=True, sans="x- x+ y- y+ z+")
    for i in range(1, nx):
        m.boite(0.12, ly, 0.10, LAITON, at=((i - nx / 2) * lx / nx, 0, 0.27), b=0, pied=True, sans="y- y+ z+")
    for j in range(1, ny):
        m.boite(lx, 0.12, 0.10, LAITON, at=(0, (j - ny / 2) * ly / ny, 0.28), b=0, pied=True, sans="x- x+ z+")
    # Un éventail dans chaque travée, tourné vers le centre.
    for i in range(nx):
        for j in range(ny):
            sx = 1 if i < nx / 2 else -1
            x0, y0 = (i + (0 if sx > 0 else 1) - nx / 2) * lx / nx, (j + 0.5 - ny / 2) * ly / ny
            for k in range(5):
                a = math.radians(-60 + 30 * k)
                l = 2.5 if k == 2 else 2.0 if k in (1, 3) else 1.5
                m.boite(l, 0.045, 0.04, LAITON, at=(x0 + sx * math.cos(a) * l / 2, y0 + math.sin(a) * l / 2, 0.31), rot=(0, 0, math.degrees(a) * sx), b=0, pied=True, sans="x- x+ z+")
    for i in range(26):
        m.boite(0.05, 0.05, 0.02, Peinture(0xDCE8F6, lueur=1.4, usure=0), at=(((i * 7.13) % 12.6) - 6.3, ((i * 11.7) % 19.6) - 9.8, 0.345), rot=(0, 0, 45), b=0, sans="x- x+ y- y+ z+")
    # Cadre à trois ressauts.
    for w, x, y, h, p in ((0.55, 7.315, 10.925, 0.40, noyer), (0.26, 6.93, 10.52, 0.27, creme), (0.10, 6.76, 10.35, 0.18, LAITON)):
        z = 0.40 - h
        for s in (1, -1):
            m.boite(w, 2 * (y + w / 2), h, p, at=(x * s, 0, z), b=0, pied=True, sans="y- y+ z+")
            m.boite(2 * (x - w / 2), w, h, p, at=(0, y * s, z), b=0, pied=True, sans="x- x+ z+")
