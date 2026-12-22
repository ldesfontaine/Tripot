"""
Planche vers les toits : deux bastaings liés, 3,30 × 0,90 × 0,08 m, qui fléchissent de 5 cm, sur une console d'acier
contre chaque mur. Origine : au milieu, au bas de la boîte du plan (z = 3,36) ; la longueur va de gauche à droite
(les deux toits sont à ±1,25 m, face des murs).
"""

import math

import bmesh

from tripot.couleurs import ACIER_SOMBRE, FONTE
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BOIS = (Peinture(0x9A7448, usure=0.6), Peinture(0x7F603C, usure=0.6))
CORDE = Peinture(0xB9A57C, usure=0.2)
FENTE = Peinture(0x241A10, usure=0)
TACHE = Peinture(0x8D7452, usure=0)
DEMI, E, FLECHE = 1.65, 0.075, 0.05


def creux(y):
    return -FLECHE * max(0.0, 1 - (y / 1.45) ** 2)


def bastaing(m, x, large, p, y0, y1, n=12):
    """Poutre fléchie, arêtes abattues."""
    bm = bmesh.new()
    c = 0.012
    section = [(-large / 2 + c, 0), (large / 2 - c, 0), (large / 2, c), (large / 2, E - c), (large / 2 - c, E), (-large / 2 + c, E), (-large / 2, E - c), (-large / 2, c)]
    rangs = []
    for i in range(n + 1):
        y = y0 + (y1 - y0) * i / n
        rangs.append([bm.verts.new((x + u, y, v + 0.005 + creux(y))) for u, v in section])
    for a, b in zip(rangs, rangs[1:]):
        for j in range(8):
            bm.faces.new([a[j], a[(j + 1) % 8], b[(j + 1) % 8], b[j]])
    bm.faces.new(rangs[0])
    bm.faces.new(rangs[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    m.ajoute(bm, p, lisse=30, ouvert=True)


def dessus(y):
    return E + 0.005 + creux(y)


def construire(m):
    bastaing(m, 0.228, 0.436, BOIS[0], -DEMI, DEMI - 0.04)
    bastaing(m, -0.228, 0.436, BOIS[1], -DEMI + 0.05, DEMI)
    # Deux brêlages de corde, trois tours chacun.
    for y in (-0.62, 0.55):
        for k in (-1, 0, 1):
            yy = y + k * 0.026
            z = dessus(yy)
            m.boite(0.918, 0.018, 0.012, CORDE, at=(0, yy, z - 0.003), b=0, pied=True)
            m.boite(0.918, 0.018, 0.012, CORDE, at=(0, yy, z - E - 0.008), b=0, pied=True)
            for s in (1, -1):
                m.boite(0.012, 0.018, E + 0.012, CORDE, at=(s * 0.453, yy, z - E - 0.006), b=0, pied=True)
        m.boite(0.045, 0.09, 0.022, CORDE, at=(0.12, y, dessus(y) + 0.008), rot=(0, 0, 30), b=0.008)
    # Aux bouts : une traverse clouée, qui repose sur le toit.
    for y in (-1.50, 1.50):
        m.boite(0.91, 0.075, 0.030, BOIS[1], at=(0, y, dessus(y) - 0.002), b=0.008, pied=True)
        for x in (-0.33, -0.12, 0.12, 0.33):
            m.boite(0.020, 0.020, 0.008, FONTE, at=(x, y, dessus(y) + 0.028), rot=(0, 0, 45), b=0, pied=True)
    # Consoles contre la face des murs.
    for s in (1, -1):
        for x in (-0.30, 0.30):
            y = s * 1.235
            m.boite(0.05, 0.016, 0.34, ACIER_SOMBRE, at=(x, y, -0.34 + creux(y) + 0.008), b=0.003, pied=True)
            m.boite(0.05, 0.24, 0.016, ACIER_SOMBRE, at=(x, s * 1.12, creux(1.12) - 0.012), b=0.003, pied=True)
            m.boite(0.030, 0.30, 0.018, ACIER_SOMBRE, at=(x, s * 1.13, creux(1.13) - 0.15), rot=(-s * 52, 0, 0), b=0)
    # L'usure : fentes en bout, traces de semelles et de plâtre.
    for x, y, l, a in ((0.20, 1.44, 0.30, 3), (-0.27, -1.40, 0.36, -4), (-0.15, 1.52, 0.20, 2)):
        m.plaque([(-0.004, -l / 2), (0.006, -l * 0.1), (0.001, l / 2), (-0.006, l * 0.15)], 0.002, FENTE, at=(x, y, dessus(y) - 0.0005), rot=(0, 0, a), b=0)
    for x, y, a in ((0.20, -0.95, 8), (0.16, -0.28, -6), (-0.18, 0.02, 4), (-0.22, 0.90, 12), (0.24, 0.30, -10)):
        m.plaque([(-0.04, -0.13), (0.035, -0.14), (0.045, -0.02), (0.012, 0.02), (0.038, 0.06), (0.028, 0.14), (-0.03, 0.13), (-0.025, 0.02)], 0.0016, TACHE, at=(x, y, dessus(y) - 0.0004), rot=(0, 0, a), b=0)
