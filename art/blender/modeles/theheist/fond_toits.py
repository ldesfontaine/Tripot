"""Toits lointains, dans la brume : une bande de 32 m, façades et pignons très simples."""

from tripot.forme import Peinture
from tripot.lieux import souche, toit_deux_pans

TAILLE = (32.03, 7.15, 15.52)
TRIANGLES = 700
OMBRE = 1.5


def construire(m):
    murs = [Peinture(c, usure=0) for c in (0xD8C6A8, 0xC9B08C, 0xA9B4B8, 0xDDD0BC, 0xC4A27C)]
    toits = [Peinture(c, usure=0) for c in (0xA85D44, 0x5C6773, 0x9A6650)]
    vitre = Peinture(0x5A6C76, usure=0)
    y = -16.0
    for i, (l, h, p, t) in enumerate(((5.4, 9.0, 6.0, 2.1), (4.2, 11.6, 5.0, 1.6), (6.2, 8.2, 6.6, 2.6), (4.8, 12.4, 5.4, 2.0), (5.6, 9.8, 6.2, 2.3), (5.8, 10.8, 5.6, 1.9))):
        c = y + l / 2
        m.boite(p, l, h, murs[i % 5], at=(0, c, 0), b=0, pied=True, sans="z- z+ x-")
        toit_deux_pans(m, 0, c, h, p, l, t, toits[i % 3], toits[(i + 1) % 3], 0.3)
        for s in (1, -1):
            m.plaque([(-p / 2, 0), (p / 2, 0), (0, t)], 0.1, murs[i % 5], at=(0, c + (l / 2 - 0.02) * s + (0.05 if s < 0 else 0.0), h), rot=(90, 0, 0), b=0)
        for k in range(2):
            for j in range(int(l // 1.7)):
                m.boite(0.06, 0.8, 1.2, vitre, at=(p / 2 + 0.02, y + 1.1 + j * 1.6, h - 2.2 - k * 2.7), b=0, sans="x- y- y+ z- z+")
        if i in (0, 3, 4):
            souche(m, -0.6, c + l * 0.25, h + t * 0.5, t * 0.5 + 0.7, toits[2], 2, toits[0])
        y += l
