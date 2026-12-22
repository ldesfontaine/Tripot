"""Ce qui part des mains et tourne autour des têtes : `fusee` éclairante, `flechette`, `etoiles` de l'assommé, `lampe_sol` (éclats d'une lampe brisée)."""

import math

from tripot.armes import GRIS, NOIR, ORANGE
from tripot.forme import Modele, Peinture, etoile

TRIANGLES = 420


def noeuds():
    f, d, e, s = (Modele(ombre=0.1, sol=False) for _ in range(4))
    # Fusée : bâton couché, bout incandescent vers l'avant. Origine au milieu.
    f.cyl(0.026, 0.20, ORANGE, at=(-0.13, 0, 0), rot=(0, 90, 0), seg=10, b=0.005)
    f.cyl(0.029, 0.05, NOIR, at=(-0.12, 0, 0), rot=(0, 90, 0), seg=10, b=0)
    f.tour([(0.026, 0), (0.034, 0.02), (0.022, 0.06), (0, 0.10)], Peinture(0xFFE9A8, lueur=4.0, usure=0), at=(0.07, 0, 0), rot=(0, 90, 0), seg=8)
    # Fléchette : pointe de caoutchouc, empennage.
    d.cyl(0.008, 0.11, GRIS, at=(-0.05, 0, 0), rot=(0, 90, 0), seg=6, b=0)
    d.tour([(0.008, 0), (0.017, 0.008), (0.013, 0.030), (0, 0.038)], ORANGE, at=(0.055, 0, 0), rot=(0, 90, 0), seg=8)
    for a in (0, 90):
        d.plaque([(-0.085, -0.032), (-0.040, -0.008), (-0.040, 0.008), (-0.085, 0.032)], 0.003, ORANGE, at=(0, 0, 0), rot=(a, 0, 0), b=0)
    # Couronne de cinq étoiles, 0,62 m de large : à faire tourner au-dessus de la tête. Origine au centre.
    for i in range(5):
        a = math.tau * i / 5
        c = Peinture((0xFFD23F, 0xFFF3C8)[i % 2], lueur=1.1, usure=0)
        with e.pose((0.27 * math.cos(a), 0.27 * math.sin(a), 0.03 * (-1) ** i), (90, 0, math.degrees(a) + 90)):
            e.plaque(etoile(0.062 if i % 2 else 0.078), 0.018, c, at=(0, 0, -0.009), b=0)
    # Éclats au sol, 0,9 m : sous une lampe qu'on vient de casser.
    verre = Peinture(0xDCE8EE, brille=1, usure=0)
    for i in range(16):
        a, r, t = i * 2.4, 0.08 + 0.42 * math.sqrt(i / 16), 0.022 + 0.020 * ((i * 7) % 5) / 4
        s.plaque([(t * k * math.cos(i + u), t * k * math.sin(i + u)) for u, k in ((0, 1.2), (2.0, 0.8), (4.1, 1.0))], 0.004, verre, at=(r * math.cos(a), r * math.sin(a), 0.004), rot=(8 * (i % 3 - 1), 6 * (i % 4 - 1), 0), b=0)
    return {"fusee": f, "flechette": d, "etoiles": e, "lampe_sol": s}
