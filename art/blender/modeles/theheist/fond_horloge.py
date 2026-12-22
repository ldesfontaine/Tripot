"""Tour d'horloge, au bout de la perspective : le repère du nord de la rue."""

from tripot.forme import Peinture

TAILLE = (6.2, 6.2, 27.0)
TRIANGLES = 1000
OMBRE = 1.5


def construire(m):
    pierre, claire = Peinture(0xD9CBB2, usure=0.1), Peinture(0xEFE6D5, usure=0.1)
    zinc, sombre = Peinture(0x5C6773, usure=0.2), Peinture(0x3A434C, usure=0)
    m.boite(5.2, 5.2, 16.0, pierre, b=0, pied=True, sans="z- z+")
    for z in (6.0, 11.4):
        m.boite(5.6, 5.6, 0.35, claire, at=(0, 0, z), b=0)
    m.boite(5.9, 5.9, 0.45, claire, at=(0, 0, 16.0), b=0, sans="z-")
    m.boite(4.7, 4.7, 4.6, pierre, at=(0, 0, 16.2), b=0, pied=True, sans="z- z+")
    m.boite(6.2, 6.2, 0.45, claire, at=(0, 0, 20.9), b=0)
    m.boite(5.3, 5.3, 4.4, zinc, at=(0, 0, 21.1), b=0, pied=True, haut=(0.10, 0.10), sans="z-")
    m.boite(0.5, 0.5, 0.9, claire, at=(0, 0, 25.4), b=0, pied=True, haut=(0.6, 0.6), sans="z-")
    m.tour([(0.10, 26.2), (0.02, 27.0), (0, 27.0)], Peinture(0xC99D4A, usure=0), seg=5, ouvert=True)
    for a in range(4):
        with m.pose(rot=(0, 0, 90 * a)):
            # Cadran, deux aiguilles sur 17 h 45, quatre repères ; baies hautes dans le fût.
            m.cyl(1.55, 0.18, sombre, at=(2.30, 0, 18.55), rot=(0, 90, 0), seg=18, b=0)
            m.cyl(1.36, 0.06, Peinture(0xF6EBD2, lueur=0.35, usure=0), at=(2.46, 0, 18.55), rot=(0, 90, 0), seg=18, b=0)
            m.boite(0.05, 1.05, 0.13, sombre, at=(2.55, -0.45, 18.55), b=0, sans="x-")
            m.boite(0.05, 0.15, 0.78, sombre, at=(2.56, 0.12, 18.20), rot=(-10, 0, 0), b=0, sans="x-")
            for y, z in ((0, 1.16), (0, -1.16), (1.16, 0), (-1.16, 0)):
                m.boite(0.04, 0.12, 0.12, sombre, at=(2.54, y, 18.55 + z), b=0, sans="x-")
            for z in (7.6, 12.6):
                m.boite(0.10, 0.75, 2.4, sombre, at=(2.58, 0, z), b=0, pied=True, sans="x-")
