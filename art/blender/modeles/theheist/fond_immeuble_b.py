"""Rue, au-dessus des façades : trois étages d'enduit ocre, volets pétrole, toit de tuiles."""

from tripot.forme import Peinture
from tripot.lieux import balcon, fenetre, souche, toit_deux_pans

TAILLE = (8.0, 5.99, 10.87)
TRIANGLES = 1000
OMBRE = 0.7


def construire(m):
    ocre, claire = Peinture(0xD8B07C, usure=0.1), Peinture(0xEFE6D5, usure=0.1)
    tuile, volet = Peinture(0xA85D44, usure=0.2), Peinture(0x35627A, usure=0.1)
    vitre, soir, fer = Peinture(0x3F5664, usure=0), Peinture(0xFFD48A, lueur=0.8, usure=0), Peinture(0x363A40, usure=0)
    m.boite(5.0, 8.0, 8.35, ocre, at=(-0.35, 0, 0), b=0, pied=True, sans="z- z+")
    with m.pose((2.15, 0, 0)):
        m.boite(0.20, 8.0, 0.16, claire, at=(0.07, 0, 2.85), b=0, sans="x- y- y+")
        m.boite(0.34, 8.0, 0.22, claire, at=(0.12, 0, 8.24), b=0, sans="x- y- y+")
        for k, z in enumerate((0.55, 3.30, 6.00)):
            for i in range(4):
                y = (i - 1.5) * 1.90
                allume = (i * 3 + k * 5) % 7 == 1
                fenetre(m, y, z, 0.82, 1.65 if k < 2 else 1.35, claire, soir if allume else vitre, volets=volet if (i + k) % 5 else None, appui=claire, croisee=k < 2)
        balcon(m, -0.95, 3.24, 3.1, fer, claire, n=8)
        # Linge à la fenêtre du haut.
        for j, c in enumerate((0xEDE9E1, 0xB84336, 0xCFA042)):
            m.boite(0.03, 0.34, 0.55, Peinture(c, usure=0), at=(0.36, 1.45 + j * 0.42, 5.58), b=0, sans="y- y+")
        m.boite(0.02, 1.5, 0.02, fer, at=(0.36, 1.87, 5.86), b=0, sans="z- z+")
    toit_deux_pans(m, -0.35, 0, 8.32, 5.0, 8.0, 1.45, tuile, Peinture(0x8E4B36, usure=0))
    for s in (1, -1):
        m.plaque([(-2.5, 0), (2.5, 0), (0, 1.40)], 0.10, ocre, at=(-0.35, 3.99 if s > 0 else -3.89, 8.32), rot=(90, 0, 0), b=0)
    souche(m, -0.9, 2.4, 8.95, 1.50, Peinture(0xB98A66, usure=0.2), 3, tuile)
