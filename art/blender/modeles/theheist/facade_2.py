"""Façade de boutique variante 2 (ocre pâle, brique douce, vitrines à carreaux, porte ouverte 1,60 m)."""

from tripot.couleurs import AMPOULE, CREME, FONTE
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    ocre = Peinture(0xD8B07C, usure=0.25)
    brique = Peinture(0xA85E4B, usure=0.35)
    pierre = CREME
    metal = Peinture(0x344A42, usure=0.35)
    vitre = Peinture(0x3B4C56, brille=0.85, usure=0.1)

    for s in (-1, 1):
        yc = 1.400 * s
        m.boite(0.450, 1.200, 0.800, brique, at=(-0.025, yc, 0.000), b=0.010, pied=True)
        m.boite(0.420, 1.200, 2.940, ocre, at=(-0.030, yc, 0.780), b=0.010, pied=True)
        m.boite(0.068, 0.920, 1.500, metal, at=(0.185, yc, 1.620), b=0.008)
        m.boite(0.028, 0.800, 1.360, vitre, at=(0.205, yc, 1.620), b=0)
        m.boite(0.045, 0.036, 1.380, metal, at=(0.205, yc, 1.620), b=0)
        for z_m in (1.35, 1.88):
            m.boite(0.045, 0.820, 0.036, metal, at=(0.205, yc, z_m), b=0)
        m.boite(0.115, 0.980, 0.080, pierre, at=(0.210, yc, 0.835), b=0.010)
        for k in range(5):
            w = 0.24 if k % 2 == 0 else 0.16
            m.boite(0.060, w, 0.48, brique, at=(0.185, (2.000 - w / 2) * s, 1.05 + k * 0.56), b=0)
        m.boite(0.490, 0.120, 2.460, pierre, at=(-0.015, 0.860 * s, 0.000), b=0.010, pied=True)

    m.boite(0.420, 1.620, 1.320, ocre, at=(-0.030, 0, 2.420), b=0, pied=True)
    m.boite(0.500, 1.860, 0.160, pierre, at=(-0.010, 0, 2.420), b=0.012, pied=True)
    m.boite(0.100, 0.240, 0.260, pierre, at=(0.200, 0, 2.540), b=0.010, haut=(1.0, 1.22))

    m.boite(0.450, 4.000, 0.420, brique, at=(-0.006, 0, 3.060), b=0, pied=True)
    m.boite(0.085, 2.600, 0.340, metal, at=(0.215, 0, 3.270), b=0.010)
    m.boite(0.035, 2.480, 0.240, pierre, at=(0.252, 0, 3.270), b=0)
    for s in (-1, 1):
        m.boite(0.065, 0.055, 0.090, FONTE, at=(0.208, 1.48 * s, 3.270), b=0)
        m.boule(0.045, AMPOULE, at=(0.232, 1.48 * s, 3.270), seg=8)

    m.boite(0.520, 4.000, 0.140, pierre, at=(0.000, 0, 3.680), b=0.014, pied=True)
    m.boite(0.560, 4.000, 0.125, brique, at=(0.000, 0, 3.820), b=0.012, pied=True)
    m.boite(0.490, 4.000, 0.058, pierre, at=(-0.015, 0, 3.942), b=0.008, pied=True)
