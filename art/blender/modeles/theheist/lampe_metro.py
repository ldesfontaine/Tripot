"""Rampe du métro : réglette de 3 m et son tube, suspendue. Origine : le dessous du tube. `entiere`, `cassee` (tube brisé, fil qui pend)."""

from tripot.forme import Modele, Peinture

TRIANGLES = 420


def noeuds():
    out = {}
    tole = Peinture(0x596673, usure=0.35)
    for nom in ("entiere", "cassee"):
        m = out[nom] = Modele(ombre=0.15, sol=False)
        m.boite(0.26, 3.0, 0.07, tole, at=(0, 0, 0.055), b=0.010, pied=True, haut=(0.7, 0.98))
        for s in (1, -1):
            m.boite(0.10, 0.05, 0.075, Peinture(0x33383E, usure=0.2), at=(0, 1.44 * s, 0.025), b=0.006)
            m.boite(0.03, 0.03, 0.05, tole, at=(0, 1.1 * s, 0.125), b=0, pied=True)
        if nom == "entiere":
            m.tour([(0.034, -1.41), (0.034, 1.41)], Peinture(0xEAF6FF, lueur=2.4, usure=0), at=(0, 0, 0.034), rot=(90, 0, 0), seg=8, lisse=80, ouvert=True)
        else:
            verre = Peinture(0xDCE8EE, brille=1, usure=0)
            m.tour([(0, -1.41), (0.034, -1.41), (0.034, -0.72), (0, -0.60)], verre, at=(0, 0, 0.034), rot=(90, 0, 0), seg=8, lisse=60)
            m.tour([(0, 0.95), (0.034, 1.06), (0.034, 1.41), (0, 1.41)], verre, at=(0, 0, 0.034), rot=(90, 0, 0), seg=8, lisse=60)
            m.tube([(0, 0.35, 0.05), (0.03, 0.30, -0.10), (-0.02, 0.36, -0.24), (0.02, 0.32, -0.33)], 0.008, Peinture(0xA8432E, usure=0), pas=8, rond=5)
            m.tube([(0, 0.42, 0.05), (0.02, 0.46, -0.08), (0.0, 0.43, -0.19)], 0.008, Peinture(0x2A2F33, usure=0), pas=6, rond=5)
    return out
