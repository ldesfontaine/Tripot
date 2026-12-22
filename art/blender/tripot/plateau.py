"""Pièces de plateau (MonoFlop, Jour de paie) : matières du joueur, socle commun. 1 = 1 unité de plateau."""

from .forme import Modele, Peinture

JOUEUR = Peinture(0xFFFFFF, usure=0, matiere="joueur")
OMBRE = Peinture(0xFFFFFF, usure=0, matiere="joueur_ombre")
LAITON = Peinture(0xDCA450, brille=0.8, usure=0.3)
IVOIRE = Peinture(0xFFF3DC, usure=0)
NOIR = Peinture(0x2B1F26, usure=0)
CORAIL = Peinture(0xE8683F, usure=0)
HAUT = 0.05


def socle(m):
    """Socle émaillé cerclé de laiton : rayon 0,19, haut 0,05."""
    if m.fin:
        m.tour([(0, 0), (0.183, 0), (0.190, 0.010), (0.190, 0.030, 0.008), (0.168, 0.046, 0.010), (0.155, 0.050), (0, 0.050)], JOUEUR, seg=40, lisse=50)
        m.tour([(0.186, 0.010), (0.197, 0.013), (0.197, 0.021), (0.186, 0.024)], LAITON, seg=40, lisse=30)
    else:
        m.tour([(0.190, 0), (0.190, 0.032), (0.160, 0.050), (0, 0.050)], JOUEUR, seg=36, lisse=50, ouvert=True)
        m.tour([(0.197, 0.012), (0.197, 0.022), (0.188, 0.024)], LAITON, seg=36, lisse=30, ouvert=True)


def pion(nom, figure):
    """Les deux versions d'un pion, socle compris."""
    out = {}
    for q, suffixe in ((0, ""), (1, "_bas")):
        m = Modele(q, ombre=0.13)
        socle(m)
        figure(m)
        out[nom + suffixe] = m
    return out


def yeux(m, peau, x, y, z, r=0.0125, iris=None):
    """Deux yeux ronds posés sur la peau (le champ rendu par `argile`), avec leur éclat."""
    for s in (1, -1):
        q, n = peau.surface(x, y * s, z)
        if iris and m.fin:
            m.boule(r * 1.28, iris, at=q - n * r * 0.62, seg=12)
        m.boule(r, NOIR, at=q - n * r * 0.18, seg=12 if m.fin else 8)
        if m.fin:
            m.boule(r * 0.33, IVOIRE, at=q + n * r * 0.62 + type(n)((0, 0, r * 0.42)), seg=6)
