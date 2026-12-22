"""Arrosoir émaillé, pomme de laiton, trois gouttes."""

import math

from tripot.forme import Peinture, courbe
from tripot.plateau import JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.31
TRIANGLES = {"": 5000, "_bas": 1300}


def figure(m):
    n = 30 if m.fin else 16
    # Le bec pointe vers l'avant gauche : la silhouette se lit de face comme de profil.
    with m.pose((-0.010, -0.040, 0), (0, 0, 52)):
        m.tour([(0, 0.048), (0.122, 0.048, 0.010), (0.130, 0.075), (0.108, 0.262, 0.012), (0.098, 0.276), (0.090, 0.270), (0.086, 0.240)], JOUEUR, seg=n, lisse=45, ouvert=True)
        for z, r in ((0.086, 0.1305), (0.236, 0.1135)):
            m.tour([(r - 0.002, z - 0.006), (r + 0.004, z), (r - 0.004, z + 0.007)], OMBRE, seg=n, lisse=80, ouvert=True)
        m.tour([(0.092, 0.248), (0, 0.250)], Peinture(0x5DA6C9, brille=1, usure=0), seg=n, ouvert=True)
        m.tube([(0.095, 0, 0.100), (0.165, 0, 0.165), (0.205, 0, 0.270), (0.248, 0, 0.360)], lambda t: 0.034 - 0.016 * t, JOUEUR, pas=12, rond=12)
        m.tube([(0.098, 0, 0.225), (0.190, 0, 0.238)], 0.0085, OMBRE, pas=1, rond=7)
        with m.pose((0.243, 0, 0.350), (0, 32, 0)):
            m.tour([(0.019, 0), (0.026, 0.012), (0.056, 0.050, 0.006), (0.054, 0.060), (0, 0.068)], LAITON, seg=20, lisse=50, ouvert=True)
            for i in range(9 if m.fin else 0):
                r = 0.0 if i == 0 else 0.020 if i < 4 else 0.040
                a = i * 2.1
                m.boule(0.0042, NOIR, at=(r * math.cos(a), r * math.sin(a), 0.0665 - r * 0.12), seg=5)
        # Anse haute, d'un bord à l'autre, manchon de bois.
        anse = courbe([(-0.112, 0, 0.135), (-0.205, 0, 0.215), (-0.190, 0, 0.390), (-0.080, 0, 0.516), (0.030, 0, 0.484), (0.085, 0, 0.268)], 24)
        m.tube(anse if m.fin else anse[::2], 0.0145, OMBRE, rond=9, brut=True)
        m.tube(anse[8:17] if m.fin else anse[8:17:2], 0.0205, Peinture(0xB07A48, usure=0), rond=9, brut=True)
    # Gouttes qui tombent de la pomme.
    c, s = math.cos(math.radians(52)), math.sin(math.radians(52))
    for d, z, r in ((0.300, 0.300, 0.013), (0.285, 0.225, 0.011), (0.262, 0.150, 0.009)):
        m.tour([(0, -r), (r * 0.8, -r * 0.6), (r, 0), (r * 0.5, r * 1.2), (0, r * 2.3)], Peinture(0x7CC4E2, brille=1, usure=0), at=(-0.010 + c * d, -0.040 + s * d, z), seg=10, lisse=70)


def noeuds():
    return pion("arrosoir", figure)
