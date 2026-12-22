"""Socle du métro : la consigne basse, emprise 1,20 × 0,60 × 1,10 m. `plein` (la mallette dans la grande case éclairée), `vide` (porte ouverte)."""

from tripot.cibles import mallette
from tripot.couleurs import ACIER, FONTE
from tripot.forme import Modele, Peinture

TAILLE = (1.20, 0.60, 1.10)
TRIANGLES = 1900
BLEU, FONCE = Peinture(0x2F6CB0, usure=0.35), Peinture(0x1E4A80, usure=0.3)
JAUNE = Peinture(0xE9B33A, usure=0.2)


def consigne(m, plein):
    m.boite(0.52, 1.12, 0.07, FONTE, b=0, pied=True)
    # Caisson en U autour de la grande case, ouverte devant.
    for y in (0.445, -0.445):
        m.boite(0.56, 0.31, 1.00, FONCE, at=(-0.005, y, 0.06), b=0.012, pied=True)
    m.boite(0.56, 0.60, 0.46, FONCE, at=(-0.005, 0, 0.06), b=0, pied=True)
    m.boite(0.03, 0.60, 0.54, FONCE, at=(-0.27, 0, 0.52), b=0, pied=True)
    m.boite(0.60, 1.20, 0.06, BLEU, at=(0, 0, 1.04), b=0.014, pied=True)
    X = 0.285
    for y in (0.445, -0.445):
        for r in range(3):
            z = 0.235 + r * 0.325
            porte(m, X, y, z, 0.285, 0.305, (r + (y > 0)) % 3)
    porte(m, X, 0, 0.290, 0.575, 0.40, 1)
    # La grande case.
    m.boite(0.50, 0.57, 0.02, ACIER, at=(-0.01, 0, 0.52), b=0, pied=True)
    m.boite(0.01, 0.56, 0.48, Peinture(0xFFE2B0, lueur=0.7, usure=0) if plein else Peinture(0x15202C, usure=0), at=(-0.25, 0, 0.785), b=0, sans="x-")
    m.boite(0.05, 0.44, 0.016, Peinture(0xFFF0D0, lueur=2.4, usure=0) if plein else Peinture(0x6A6458, usure=0), at=(0.16, 0, 1.030), b=0)
    for s in (1, -1):
        m.boite(0.03, 0.026, 0.52, JAUNE, at=(X, 0.292 * s, 0.785), b=0.004)
    for z in (0.53, 1.035):
        m.boite(0.03, 0.61, 0.026, JAUNE, at=(X, 0, z), b=0.004)


def porte(m, x, y, z, l, h, k):
    m.boite(0.03, l - 0.02, h - 0.02, BLEU, at=(x - 0.004, y, z), b=0.006, sans="x-")
    m.boite(0.006, 0.075, 0.042, JAUNE, at=(x + 0.012, y + l * 0.26, z + h * 0.30), b=0, sans="x-")
    m.boite(0.020, 0.044, 0.062, ACIER, at=(x + 0.005, y - l * 0.32, z), b=0)
    if k:
        # Une clé absente : la case est prise.
        m.boite(0.016, 0.010, 0.030, JAUNE, at=(x + 0.007, y - l * 0.32, z - 0.044), b=0)
    for i in range(3):
        m.boite(0.004, l * 0.42, 0.010, FONCE, at=(x + 0.011, y, z - h * 0.22 - i * 0.026), b=0, sans="x-")


def noeuds():
    p, v = Modele(), Modele()
    consigne(p, True)
    with p.pose((0.08, 0, 0.54), (0, 0, -7)):
        mallette(p)
    consigne(v, False)
    # La porte vitrée, forcée, reste ouverte contre la case voisine.
    with v.pose((0.262, 0.30, 0.785), (0, 0, 84)):
        v.boite(0.030, 0.018, 0.47, JAUNE, at=(0.012, 0, 0), b=0)
    v.boite(0.14, 0.09, 0.004, Peinture(0xF1EEE8, usure=0), at=(0.10, 0.12, 0.543), rot=(0, 0, 24), b=0)
    v.boite(0.05, 0.030, 0.012, JAUNE, at=(0.16, -0.14, 0.546), rot=(0, 0, 50), b=0)
    return {"plein": p, "vide": v}
