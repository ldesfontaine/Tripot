"""Sortie du casino : porte de livraison à deux battants, dos au mur. `ferme` (barre et chaîne), `ouvert` (le quai éclairé)."""

from tripot.couleurs import ACIER, CAOUTCHOUC, JAUNE
from tripot.forme import Modele, Peinture
from tripot.portes import fuite, voyant_sortie

TAILLE_MAX = (2.0, 2.4)
TRIANGLES = 1600
CADRE, PORTE = Peinture(0x3B3F45, usure=0.4), Peinture(0x7A3A34, usure=0.35)
L, H = 1.68, 1.98


def battant(m, sens):
    l = L / 2 - 0.01
    m.boite(0.055, l, H - 0.03, PORTE, at=(0, sens * l / 2, 0.02), b=0.008, pied=True)
    m.boite(0.062, l - 0.10, 0.26, ACIER, at=(0, sens * l / 2, 0.06), b=0.004, pied=True)
    m.cyl(0.155, 0.070, CADRE, at=(-0.035, sens * l / 2, 1.62), rot=(0, 90, 0), seg=16, b=0.006)
    m.cyl(0.125, 0.076, Peinture(0x2A3A44, brille=0.8, usure=0), at=(-0.038, sens * l / 2, 1.62), rot=(0, 90, 0), seg=16, b=0)
    for x in (0.05,):
        m.boite(0.05, l - 0.20, 0.05, ACIER, at=(x + 0.02, sens * l / 2, 1.02), b=0.010)
        for y in (0.13, l - 0.13):
            m.boite(0.06, 0.05, 0.09, CADRE, at=(x, sens * y, 1.02), b=0.008)


def noeuds():
    out = {}
    for nom in ("ferme", "ouvert"):
        m = out[nom] = Modele()
        ouvert = nom == "ouvert"
        for s in (1, -1):
            m.boite(0.20, 0.13, H, CADRE, at=(0.10, s * (L / 2 + 0.065), 0), b=0.010, pied=True)
            for k in range(6):
                m.boite(0.206, 0.136, 0.055, JAUNE, at=(0.10, s * (L / 2 + 0.065), 0.08 + k * 0.13), b=0)
        m.boite(0.20, L + 0.26, 0.13, CADRE, at=(0.10, 0, H + 0.065), b=0.010)
        if ouvert:
            fuite(m, L, H, [Peinture(c, usure=0) for c in (0x4A3F33, 0x5E5040, 0x77654E, 0x957E5F)] + [Peinture(0xFFE2B0, lueur=0.9, usure=0)], serre=0.76)
            for s in (1, -1):
                # Palettes et rouleaux, vus au fond du quai.
                m.boite(0.006, 0.22, 0.20, Peinture(0x7A5A3A, usure=0), at=(0.026, 0.62 * s, 0.22), b=0, sans="x-")
                with m.pose((0.085, s * L / 2, 0), ech=(0.55, 0.26, 1)):
                    battant(m, -s)
        else:
            m.boite(0.006, L, H, Peinture(0x101214, usure=0), at=(0.004, 0, H / 2), b=0, sans="x-")
            for s in (1, -1):
                with m.pose((0.10, s * L / 2, 0)):
                    battant(m, -s)
            m.boite(0.05, L * 0.62, 0.09, JAUNE, at=(0.215, 0, 1.24), b=0.012)
            for s in (1, -1):
                m.boite(0.08, 0.05, 0.14, CADRE, at=(0.205, 0.42 * s, 1.23), b=0.008)
            m.boite(0.05, 0.10, 0.085, ACIER, at=(0.25, 0, 1.16), b=0.012)
            m.tore(0.030, 0.009, CAOUTCHOUC, at=(0.25, 0, 1.205), rot=(90, 0, 90), arc=(0, 180), seg=10, rond=4)
        # Butoirs de caoutchouc, lampe-plafonnier.
        voyant_sortie(m, 0, 2.262, ouvert)
    return out


