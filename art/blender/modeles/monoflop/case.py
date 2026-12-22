"""Case kanak : haut cône de paille d'une seule pente, poteaux, flèche faîtière sculptée."""

import math

from tripot.forme import Peinture

HAUTEUR, RAYON = (0.43, 0.45), 0.24
TRIANGLES = 700
OMBRE = 0.12


def construire(m):
    m.tour([(0.172, 0), (0.172, 0.014), (0.140, 0.016)], Peinture(0xB9A58A, usure=0), seg=16, ouvert=True)
    m.tour([(0.134, 0.012), (0.138, 0.110)], Peinture(0xCFAE7E, usure=0, bas=0x94704A), seg=16, ouvert=True)
    for i in range(7):
        a = math.radians(50 + 260 / 6 * i)
        m.boite(0.016, 0.020, 0.100, Peinture(0x7A4A2C, usure=0.2), at=(0.146 * math.cos(a), 0.146 * math.sin(a), 0.062), rot=(0, 0, math.degrees(a)), b=0)
    # Paille : un cône continu, trois tons en brins irréguliers du faîte à l'égout.
    tons = [Peinture(c, usure=0) for c in (0xCD9850, 0xDDB06A, 0xBC8640)]
    n = 36
    brin = lambda c: tons[(lambda i: (i * 7 + i // 3) % 3)(int((math.atan2(c.y, c.x) % math.tau) / math.tau * n))]
    m.tour([(0.196, 0.078), (0.210, 0.084), (0.188, 0.122), (0.098, 0.262), (0.014, 0.386), (0, 0.388)], brin, seg=n, lisse=60, ouvert=True)
    m.tour([(0.130, 0.096), (0.196, 0.078)], Peinture(0x7A5228, usure=0), seg=16, ouvert=True)
    # Lien de cordage sous le faîte.
    m.tour([(0.028, 0.366), (0.031, 0.372), (0.016, 0.384)], Peinture(0x7E4F2B, usure=0), seg=10, ouvert=True)
    # Porte basse, deux chambranles, seuil.
    m.boite(0.030, 0.062, 0.078, Peinture(0x33201C, usure=0), at=(0.128, 0, 0.012), b=0, pied=True)
    for s in (1, -1):
        m.boite(0.018, 0.018, 0.090, Peinture(0x8E3B2C, usure=0.2), at=(0.146, 0.040 * s, 0.012), b=0, pied=True)
    m.boite(0.044, 0.090, 0.012, Peinture(0x9C8468, usure=0.2), at=(0.176, 0, 0), b=0, pied=True)
    # Flèche faîtière : aiguille, losange ajouré, deux pointes.
    bois = Peinture(0x5E3622, usure=0.2)
    m.plaque([(-0.004, 0), (0.004, 0), (0.005, 0.010), (0.016, 0.018), (0.007, 0.026), (0.013, 0.034), (0.004, 0.040), (0, 0.062), (-0.004, 0.040), (-0.013, 0.034), (-0.007, 0.026), (-0.016, 0.018), (-0.005, 0.010)], 0.008, bois, at=(-0.004, 0, 0.379), rot=(90, 0, 90), b=0)
