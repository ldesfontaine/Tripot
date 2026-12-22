"""Rue, au-dessus des façades : deux étages de pierre craie, balcon filant, comble en zinc à lucarnes."""

from tripot.forme import Peinture
from tripot.lieux import balcon, fenetre, souche

TAILLE = (8.0, 5.8, 9.4)
TRIANGLES = 900
OMBRE = 0.7


def construire(m):
    pierre, claire = Peinture(0xE4D8C4, usure=0.1), Peinture(0xEFE6D5, usure=0.1)
    zinc, volet = Peinture(0x5C6773, usure=0.2), Peinture(0x6F8F78, usure=0.1)
    vitre, soir, fer = Peinture(0x3F5664, usure=0), Peinture(0xFFD48A, lueur=0.8, usure=0), Peinture(0x363A40, usure=0)
    m.boite(5.0, 8.0, 6.3, pierre, at=(-0.35, 0, 0), b=0, pied=True, sans="z- z+")
    with m.pose((2.15, 0, 0)):
        for z in (3.05, 6.10):
            m.boite(0.22, 8.0, 0.20, claire, at=(0.08, 0, z), b=0, sans="x- y- y+")
        m.boite(0.42, 8.0, 0.18, claire, at=(0.14, 0, 6.30), b=0, sans="x- y- y+")
        for s in (1, -1):
            m.boite(0.12, 0.42, 6.1, claire, at=(0.04, 3.79 * s, 0), b=0, pied=True, sans="x- z- z+")
        for i in range(3):
            y = (i - 1) * 2.45
            fenetre(m, y, 0.55, 1.0, 1.95, claire, soir if i == 2 else vitre, volets=volet, appui=claire)
            fenetre(m, y, 3.35, 1.0, 2.15, claire, vitre if i else soir, volets=volet)
        balcon(m, 0, 3.28, 7.2, fer, claire, n=15)
    # Comble brisé : un pan raide de zinc, un dessus plat, trois lucarnes.
    m.boite(5.2, 8.0, 2.1, zinc, at=(-0.30, 0, 6.38), b=0, pied=True, haut=(0.76, 1.0), sans="z-")
    for i in range(3):
        y = (i - 1) * 2.45
        m.boite(1.1, 1.15, 1.45, claire, at=(1.55, y, 6.60), b=0, pied=True, sans="x- z-")
        m.boite(1.3, 1.40, 0.16, zinc, at=(1.55, y, 8.02), b=0, pied=True, sans="x-")
        m.boite(0.04, 0.72, 1.0, vitre if i != 1 else soir, at=(2.11, y, 7.25), b=0, sans="x- y- y+ z- z+")
    souche(m, -0.6, 3.2, 8.4, 0.58, Peinture(0xA47555, usure=0.2), 3, Peinture(0xB5643F, usure=0))
    souche(m, -1.0, -3.3, 8.4, 0.52, Peinture(0xA47555, usure=0.2), 2, Peinture(0xB5643F, usure=0))
