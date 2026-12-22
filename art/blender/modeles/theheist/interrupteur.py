"""Interrupteur mural, centré sur son mur : `allume`, `eteint`. Éteint, une veilleuse orange le signale dans le noir."""

from tripot.forme import Modele, Peinture

TRIANGLES = 260


def noeuds():
    out = {}
    for nom, s in (("allume", 1), ("eteint", -1)):
        m = out[nom] = Modele(ombre=0.1, sol=False)
        m.boite(0.022, 0.19, 0.27, Peinture(0xE8E2D4, usure=0.2), at=(0.011, 0, 0), b=0.006, sans="x-")
        m.boite(0.016, 0.12, 0.17, Peinture(0x3A3F45, usure=0.2), at=(0.026, 0, 0.015), b=0.004, sans="x-")
        m.boite(0.030, 0.095, 0.135, Peinture(0xF6F2E8, usure=0.25), at=(0.036, 0, 0.015), rot=(0, 13 * s, 0), b=0.006)
        m.cyl(0.013, 0.010, Peinture(0x6FE07A, lueur=1.2, usure=0) if s > 0 else Peinture(0xFF9A3C, lueur=2.4, usure=0), at=(0.020, 0, -0.105), rot=(0, 90, 0), seg=8, b=0)
    return out
