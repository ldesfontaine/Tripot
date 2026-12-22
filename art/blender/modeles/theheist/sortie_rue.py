"""Sortie de la rue : un portail de fer entre deux piles de pierre, dos au mur. `ferme` (chaîne et cadenas), `ouvert` (la rue voisine, sous la lune)."""

import math

from tripot.couleurs import LAITON
from tripot.forme import Modele, Peinture
from tripot.portes import entre, fond, halo, voyant_sortie

TAILLE_MAX = (2.0, 2.4)
TRIANGLES = 2400
PIERRE, FER = Peinture(0xB9AD99, usure=0.3), Peinture(0x2C3138, brille=0.3, usure=0.5)
L, H = 1.36, 1.92


def vantail(m, sens):
    """Vantail, gond à y = 0, vers `sens`."""
    l = L / 2 - 0.01
    y = lambda t: sens * (0.02 + (l - 0.04) * t)
    haut = lambda t: H - 0.28 + 0.24 * math.sin(t * math.pi / 2)
    for t in (0, 1):
        m.boite(0.045, 0.04, haut(t), FER, at=(0, y(t), 0.03), b=0.006, pied=True)
    for z in (0.16, 0.95, 1.05):
        m.boite(0.035, l, 0.035, FER, at=(0, sens * l / 2, z), b=0)
    for i in range(1, 5):
        t = i / 5
        m.boite(0.022, 0.022, haut(t) - 0.14, FER, at=(0, y(t), 0.14), b=0, pied=True)
        m.tour([(0.024, 0), (0.030, 0.03), (0, 0.13)], LAITON if i % 2 else FER, at=(0, y(t), haut(t)), seg=6)
        if i % 2:
            m.tore(0.055, 0.009, FER, at=(0, y(t), 1.0), rot=(0, 90, 0), seg=10, rond=4)
    m.boite(0.014, l - 0.08, 0.72, Peinture(0x3A424B, usure=0.3), at=(-0.012, sens * l / 2, 0.56), b=0)
    m.tube([(0, y(i / 8), haut(i / 8) - 0.07) for i in range(9)], 0.016, FER, pas=8, rond=5)


def noeuds():
    out = {}
    for nom in ("ferme", "ouvert"):
        m = out[nom] = Modele()
        ouvert = nom == "ouvert"
        for s in (1, -1):
            m.boite(0.30, 0.28, 2.00, PIERRE, at=(0.15, s * (L / 2 + 0.155), 0), b=0.02, pied=True)
            for z in (0.0, 1.96):
                m.boite(0.33, 0.31, 0.12, PIERRE, at=(0.165, s * (L / 2 + 0.160), z), b=0.02, pied=True)
            for z in (0.6, 1.1, 1.6):
                m.boite(0.31, 0.29, 0.012, Peinture(0x7D7364, usure=0), at=(0.15, s * (L / 2 + 0.155), z), b=0)
            m.boule(0.115, PIERRE, at=(0.165, s * (L / 2 + 0.160), 2.17), seg=10)
        if ouvert:
            # La rue voisine : ciel de lune, pavés mouillés, toits en ombre chinoise, un réverbère.
            def nuit(u, v):
                c = entre(0x5F86A8, 0x16243A, (v - 0.42) / 0.5) if v > 0.42 else entre(0x1A2430, 0x3F5B75, v / 0.42)
                return c + entre(0x000000, 0xFFC878, halo(u, v, 0.34, 0.62, 0.30, 0.17) * 0.6 + halo(u, v, 0.34, 0.14, 0.14, 0.16) * 0.35)

            fond(m, L, H, nuit, lueur=0.55)
            toit = Peinture(0x121A26, usure=0)
            for pts in ([(-0.68, 0.70), (-0.16, 0.70), (-0.16, 1.18), (-0.30, 1.34), (-0.52, 1.34), (-0.68, 1.20)], [(0.02, 0.76), (0.68, 0.76), (0.68, 1.40), (0.46, 1.56), (0.20, 1.40), (0.02, 1.40)]):
                m.plaque(pts, 0.006, toit, at=(0.006, 0, 0), rot=(90, 0, 90), b=0)
            for y, z in ((-0.50, 0.98), (-0.32, 1.12), (0.52, 1.24)):
                m.boite(0.006, 0.075, 0.11, Peinture(0xFFD59A, lueur=1.3, usure=0), at=(0.016, y, z), b=0, sans="x-")
            m.boite(0.006, 0.022, 0.92, Peinture(0x0C1118, usure=0), at=(0.018, 0.23, 0.26), b=0, pied=True, sans="x-")
            m.boule(0.050, Peinture(0xFFE2A8, lueur=2.4, usure=0), at=(0.020, 0.23, 1.20), ech=(0.2, 1, 1.2), seg=8)
            for s in (1, -1):
                with m.pose((0.10, s * L / 2, 0), ech=(0.8, 0.26, 1)):
                    vantail(m, -s)
        else:
            m.boite(0.006, L, H, Peinture(0x10161D, usure=0), at=(0.004, 0, H / 2), b=0, sans="x-")
            for s in (1, -1):
                with m.pose((0.22, s * L / 2, 0)):
                    vantail(m, -s)
            for i in range(7):
                a = math.tau * i / 7
                m.tore(0.030, 0.009, LAITON, at=(0.255 + 0.02 * math.cos(a), 0.085 * math.sin(a), 1.13 + 0.06 * math.cos(a)), rot=(90 if i % 2 else 0, 40 * i, 0), seg=8, rond=4)
            m.boite(0.045, 0.10, 0.085, LAITON, at=(0.275, 0, 0.99), b=0.012)
            m.tore(0.030, 0.009, FER, at=(0.275, 0, 1.04), rot=(90, 0, 90), arc=(0, 180), seg=10, rond=4)
        m.boite(0.05, L + 0.1, 0.05, FER, at=(0.10, 0, 2.06), b=0.008)
        voyant_sortie(m, 0, 2.225, ouvert)
    return out
