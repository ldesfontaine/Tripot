"""
Vitrine du casino, emprise 1,20 × 0,60 × 1,10 m. `plein` (la caisse sous sa lampe), `vide` (lampe éteinte, jetons épars), et `meuble`, celui du caissier :
il ne se montre que si la salle peinte manque, dont salle/caisse.glb est le vrai (kit.py, caisse).
"""

from tripot.cibles import JETONS, VELOURS, jetons, pile
from tripot.couleurs import AMPOULE, FONTE, LAITON
from tripot.forme import Modele, Peinture

TAILLE = {"meuble": (1.20, 0.60, 1.10)}
TAILLE_MAX = (1.20, 1.10)
TRIANGLES = 2400
NOYER, PANNEAU = Peinture(0x4A2A1E, usure=0.4), Peinture(0x63382A, usure=0.35)


def meuble(m):
    m.boite(0.52, 1.12, 0.07, FONTE, b=0, pied=True)
    m.boite(0.56, 1.16, 0.54, NOYER, at=(0, 0, 0.06), b=0.012, pied=True)
    for s in (1, -1):
        for y in (-0.37, 0, 0.37):
            m.boite(0.022, 0.32, 0.40, PANNEAU, at=(0.278 * s, y, 0.335), b=0.008)
            m.boite(0.028, 0.10, 0.10, LAITON, at=(0.278 * s, y, 0.335), rot=(45, 0, 0), b=0)
    m.boite(0.60, 1.20, 0.05, NOYER, at=(0, 0, 0.60), b=0.012, pied=True)
    m.boite(0.52, 1.10, 0.012, VELOURS, at=(0, 0, 0.648), b=0, pied=True)
    # Rambarde de laiton sur trois côtés, et la rampe de lumière au-dessus.
    for y in (0.565, -0.565):
        for x in (0.26, -0.26):
            m.cyl(0.014, 0.40, LAITON, at=(x, y, 0.65), seg=8, b=0)
        m.boite(0.54, 0.024, 0.024, LAITON, at=(0, y, 0.86), b=0)
    m.boite(0.024, 1.13, 0.024, LAITON, at=(-0.26, 0, 0.86), b=0)
    m.boite(0.60, 1.20, 0.050, NOYER, at=(0, 0, 1.050), b=0.012, pied=True)


def rampe(m, allumee):
    """Sous le dais."""
    m.boite(0.06, 0.96, 0.016, AMPOULE.avec(lueur=2.2) if allumee else Peinture(0x6A6458, usure=0), at=(0.10, 0, 1.026), b=0)


def noeuds():
    b, p, v = Modele(), Modele(), Modele()
    meuble(b)
    rampe(p, True)
    p.boite(0.20, 0.52, 0.03, LAITON, at=(-0.02, 0, 0.66), b=0.006, pied=True)
    with p.pose((-0.01, 0, 0.690), (0, -10, 0)), p.pose(ech=0.86):
        jetons(p)
    for x, y, n, c in ((0.08, 0.36, 5, 0), (0.15, 0.42, 3, 3), (0.06, 0.45, 7, 1), (0.10, -0.37, 6, 2), (0.16, -0.44, 4, 0), (0.05, -0.46, 2, 4)):
        pile(p, x, y, 0.660, n, JETONS[c])
    rampe(v, False)
    v.boite(0.20, 0.52, 0.03, LAITON, at=(0.02, 0.03, 0.66), rot=(0, 0, 9), b=0.006, pied=True)
    for x, y, n, c in ((0.08, 0.36, 2, 0), (0.10, -0.40, 3, 2)):
        pile(v, x, y, 0.660, n, JETONS[c])
    for x, y, c in ((0.20, 0.22, 1), (0.15, 0.30, 3), (0.21, -0.12, 0), (0.17, -0.22, 2), (0.05, 0.44, 4), (0.22, -0.33, 3), (0.13, -0.05, 1)):
        v.cyl(0.032, 0.012, Peinture(JETONS[c], usure=0), at=(x, y, 0.660), seg=10, b=0)
    return {"meuble": b, "plein": p, "vide": v}
