"""Sortie du métro : la grille au pied d'un escalier, dos au mur. `ferme` (grille baissée), `ouvert` (les marches montent vers la nuit)."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, JAUNE
from tripot.forme import Modele, Peinture
from tripot.portes import voyant_sortie

TAILLE_MAX = (2.0, 2.4)
TRIANGLES = 1900
CADRE = Peinture(0x4A5662, usure=0.35)
L, H = 1.76, 1.86


def marches(m):
    """Onze marches qui rétrécissent vers une bouche claire : contremarche sombre, nez éclairé."""
    m.boite(0.006, L, H, Peinture(0x1B2229, usure=0), at=(0.003, 0, H / 2), b=0, sans="x-")
    n, z = 9, 0.0
    for i in range(n):
        k = 0.90**i
        l, h = L * (0.96 * k + 0.02), 0.205 * k
        t = i / (n - 1)
        ton = lambda a, b: sum(round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s for s in (16, 8, 0))
        m.boite(0.006, l, h, Peinture(ton(0x3A434B, 0x71899C), usure=0), at=(0.010 + i * 0.002, 0, z + h / 2), b=0, sans="x-")
        m.boite(0.008, l, h * 0.22, Peinture(ton(0x7C858B, 0xB9D0DF), usure=0), at=(0.012 + i * 0.002, 0, z + h * 0.89), b=0, sans="x-")
        z += h
    l = L * 0.90**n
    m.boite(0.006, l, H - z - 0.16, Peinture(0x8FB2CF, lueur=0.8, usure=0), at=(0.034, 0, z + (H - z - 0.16) / 2), b=0, sans="x-")
    for s in (1, -1):
        # Main courante en fuite.
        m.plaque([(s * L * 0.455, 0.86), (s * L * 0.455, 0.92), (s * l * 0.56, z + 0.30), (s * l * 0.56, z + 0.27)][::s], 0.012, JAUNE, at=(0.030, 0, 0), rot=(90, 0, 90), b=0)


def noeuds():
    out = {}
    for nom in ("ferme", "ouvert"):
        m = out[nom] = Modele()
        ouvert = nom == "ouvert"
        for s in (1, -1):
            m.boite(0.16, 0.12, H + 0.03, CADRE, at=(0.08, s * (L / 2 + 0.06), 0), b=0.012, pied=True)
        # Coffre du rideau, enroulé.
        m.boite(0.26, L + 0.24, 0.24, CADRE, at=(0.13, 0, H + 0.14), b=0.03)
        marches(m)
        bas = H - 0.22 if ouvert else 0.05
        lames = 1 if ouvert else 11
        for i in range(lames + 1):
            m.boite(0.030, L, 0.026, ACIER, at=(0.10, 0, bas + (H - bas) * i / (lames + 1)), b=0)
        for i in range(13):
            m.boite(0.018, 0.022, H - bas, ACIER_SOMBRE, at=(0.10, (i - 6) * L / 13.2, bas), b=0, pied=True)
        m.boite(0.06, L, 0.08, JAUNE, at=(0.10, 0, bas), b=0.010)
        if not ouvert:
            m.boite(0.07, 0.16, 0.13, ACIER, at=(0.135, 0, 0.17), b=0.012)
            m.cyl(0.018, 0.02, ACIER_SOMBRE, at=(0.165, 0, 0.17), rot=(0, 90, 0), seg=8)
        voyant_sortie(m, 0, H + 0.40, ouvert)
    return out
