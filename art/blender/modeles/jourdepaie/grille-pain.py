"""Grille-pain chromé, deux tartines qui sautent."""

from tripot.forme import Peinture, superellipse
from tripot.plateau import IVOIRE, JOUEUR, LAITON, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.60), 0.25
TRIANGLES = {"": 5000, "_bas": 1300}


def tartine(m, x, y, z, penche):
    """Tranche de pain de mie : croûte, mie, coup de beurre."""
    contour = [(-0.082, -0.092), (0.082, -0.092), (0.086, 0.030), (0.100, 0.062), (0.088, 0.096), (0.050, 0.106), (-0.050, 0.106), (-0.088, 0.096), (-0.100, 0.062), (-0.086, 0.030)]
    with m.pose((x, y, z), (90 + penche, 0, 90)):
        m.plaque(contour, 0.034, Peinture(0xA8662F, usure=0.2), at=(0, 0, -0.017), b=0.007, seg=2 if m.fin else 1)
        mie = [(a * 0.88, b * 0.88 + 0.001) for a, b in contour]
        for s in (1, -1):
            m.plaque(mie, 0.005, Peinture(0xE9BE7E, usure=0), at=(0, 0, 0.0145 if s > 0 else -0.0195), b=0)


def figure(m):
    # Coque arrondie, socle, bandeau, fentes sombres.
    with m.pose((0, 0, 0.050)):
        with m.pose(rot=(0, 0, -18)):
            m.boite(0.232, 0.386, 0.040, OMBRE, b=0.018, seg=2 if m.fin else 1, pied=True)
            m.boite(0.224, 0.376, 0.226, JOUEUR, at=(0, 0, 0.024), b=0.058, seg=6 if m.fin else 3, pied=True)
            for x in (-0.042, 0.042):
                m.plaque([(b, a) for a, b in superellipse(0.134, 0.025, 6, 20 if m.fin else 12)][::-1], 0.008, LAITON, at=(x, 0, 0.243), b=0.002)
                m.plaque([(b, a) for a, b in superellipse(0.126, 0.018, 6, 20 if m.fin else 12)][::-1], 0.002, NOIR, at=(x, 0, 0.2505), b=0)
            tartine(m, 0.042, 0.004, 0.345, 0)
            tartine(m, -0.042, -0.006, 0.386, 2)
            # Levier dans sa glissière, bouton de cuisson, voyant, rainures.
            m.boite(0.020, 0.006, 0.130, NOIR, at=(0, 0.189, 0.130), b=0)
            m.boite(0.052, 0.034, 0.024, IVOIRE, at=(0, 0.203, 0.176), b=0.008)
            m.cyl(0.026, 0.014, LAITON, at=(0.112, 0.105, 0.105), rot=(0, 90, 0), seg=18, b=0.004)
            m.boite(0.006, 0.005, 0.020, NOIR, at=(0.127, 0.105, 0.114), b=0)
            m.boule(0.008, Peinture(0xFF7A3C, lueur=1.6, usure=0), at=(0.1115, 0.105, 0.160), seg=8)
            for i in range(4 if m.fin else 0):
                m.boite(0.005, 0.170, 0.009, OMBRE, at=(0.1115, -0.045, 0.085 + i * 0.026), b=0.002)
            for a in (1, -1):
                for b in (1, -1):
                    m.cyl(0.018, 0.012, NOIR, at=(0.080 * a, 0.150 * b, -0.004), seg=8, b=0)


def noeuds():
    return pion("grille-pain", figure)
