"""Tableau électrique, 0,60 × 0,15 × 0,90 m. Origine : au pied du mur ; le coffret va de 1 à 1,90 m. `allume` (manette haute, voyant vert), `coupe` (manette basse, voyant rouge)."""

from tripot.couleurs import ACIER, JAUNE, PLASTIQUE_NOIR
from tripot.forme import Modele, Peinture

TRIANGLES = 900
L, H, P, CZ = 0.60, 0.90, 0.15, 1.45


def noeuds():
    out = {}
    tole, fond = Peinture(0x5F706A, usure=0.4), Peinture(0xC9CEC8, usure=0.1)
    for nom, s in (("allume", 1), ("coupe", -1)):
        m = out[nom] = Modele(ombre=0.15, sol=False)
        with m.pose((0, 0, CZ)):
            m.boite(0.02, L - 0.03, H - 0.03, fond, at=(0.012, 0, 0), b=0, sans="x-")
            for y, z, a, b in (((L - 0.03) / 2, 0, 0.03, H), (-(L - 0.03) / 2, 0, 0.03, H), (0, (H - 0.03) / 2, L, 0.03), (0, -(H - 0.03) / 2, L, 0.03)):
                m.boite(0.10, a, b, tole, at=(0.05, y, z), b=0.004, sans="x-")
            # Trois rangées de disjoncteurs ; coupés, ils sont tous en bas.
            for r in range(3):
                z = -0.02 - r * 0.145
                m.boite(0.045, L * 0.84, 0.100, PLASTIQUE_NOIR, at=(0.045, 0, z), b=0, sans="x-")
                for c in range(8):
                    on = s if s < 0 or (r, c) != (1, 5) else -1
                    m.boite(0.036, 0.028, 0.034, Peinture(0xEDE9E1, usure=0) if c % 4 else Peinture(0xD4622A, usure=0), at=(0.080, (c - 3.5) * 0.060, z + 0.020 * on), b=0, sans="x-")
            # La grande manette, celle qu'on cherche.
            m.boite(0.045, 0.14, 0.27, Peinture(0x2A2F35, usure=0.2), at=(0.040, 0.165, 0.260), b=0, sans="x-")
            with m.pose((0.060, 0.165, 0.260), (0, -64 * s, 0)):
                m.boite(0.15, 0.030, 0.026, ACIER, at=(0.065, 0, 0), b=0)
                m.boite(0.045, 0.105, 0.050, Peinture(0xD8402F, usure=0.3), at=(0.140, 0, 0), b=0.010)
            for k, c in enumerate((0x35C46A, 0xD8402F)):
                on = (k == 0) == (s > 0)
                m.cyl(0.036, 0.020, Peinture(c, lueur=2.6, usure=0) if on else Peinture(0x3A3F45, usure=0), at=(0.022, 0.015 - 0.11 * k, 0.330), rot=(0, 90, 0), seg=10, b=0)
            # Triangle de danger, étiquette, câbles.
            m.plaque([(-0.19, 0.155), (-0.05, 0.155), (-0.12, 0.275)], 0.008, JAUNE, at=(0.022, 0, 0), rot=(90, 0, 90), b=0)
            m.plaque([(-0.128, 0.215), (-0.104, 0.215), (-0.124, 0.172), (-0.120, 0.200), (-0.140, 0.200), (-0.118, 0.250)][::-1], 0.004, PLASTIQUE_NOIR, at=(0.030, 0, 0), rot=(90, 0, 90), b=0)
            for y, c in ((0.20, 0xA8432E), (0.16, 0x2A2F33), (-0.20, 0xE0AE2B)):
                m.tube([(0.03, y, -0.355), (0.05, y * 0.92, -0.39), (0.03, y * 0.8, -0.425)], 0.010, Peinture(c, usure=0), pas=2, rond=4)
        # Le fourreau qui monte au plafond.
        m.boite(0.06, 0.10, 0.55, tole, at=(0.03, 0.0, 1.90), b=0, pied=True, sans="x- z-")
    return out
