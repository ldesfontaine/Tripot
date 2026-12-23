"""
Panneau d'affichage de la rue, 2,10 m de haut, 0,16 d'épaisseur : contreplaqué dans un cadre de tube, vraies
affiches collées des deux côtés (au plus un coin décollé par face), semelles lestées (qui débordent à ±0,23).
Origine : au sol, au milieu ; la longueur va de gauche à droite. Nœuds `l16` et `l28`.
"""

from tripot.couleurs import ACIER, ACIER_SOMBRE
from tripot.forme import Modele, Peinture

from modeles.theheist.palissade import affiche, pied

TRIANGLES = 1800
PLAQUE = Peinture(0x6F6250, usure=0.3)
H = 2.10


def noeuds():
    out = {}
    for nom, L, graine in (("l16", 1.6, 21), ("l28", 2.8, 33)):
        m = out[nom] = Modele(ombre=0.3)
        m.boite(0.048, L - 0.08, H - 0.14, PLAQUE, at=(0, 0, 0.07), b=0, pied=True)
        for s in (1, -1):
            m.boite(0.085, 0.060, H, ACIER_SOMBRE, at=(0, s * (L / 2 - 0.03), 0), b=0.014, pied=True)
            pied(m, s * (L / 2 - 0.07))
        for z in (0.04, H - 0.07):
            m.boite(0.085, L - 0.12, 0.060, ACIER_SOMBRE, at=(0, 0, z), b=0.012, pied=True)
        n = 2 if L > 2 else 1
        for face in (1, -1):
            for i in range(n):
                y = (i - (n - 1) / 2) * 1.24
                affiche(m, y, 1.22, 1.06 if n > 1 else 1.18, 1.42, face, graine + i + face, couche=0, coin=(i == 0))
                affiche(m, y + 0.22 * face, 0.78, 0.50, 0.56, face, graine + 7 + i, couche=1, coin=False)
        for s in (1, -1):
            for z in (0.25, 1.95):
                m.cyl(0.022, 0.09, ACIER, at=(-0.045, s * (L / 2 - 0.10), z), rot=(0, 90, 0), seg=8, b=0)
    return out
