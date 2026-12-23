"""
Grille d'aération, 1,00 × 1,02 × 0,06 m (le passage du jeu). Origine : au sol, au milieu. `fermee` (volet à lames dans son cadre),
`ouverte` (cadre vide, volet décroché et posé de biais contre le mur, à sa gauche).
"""

from tripot.couleurs import ACIER, ACIER_SOMBRE, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 900
CADRE = Peinture(0x767D84, brille=0.4, usure=0.5)
LAME = Peinture(0xA3AAB0, brille=0.5, usure=0.45)
TROU = Peinture(0x15171A, usure=0)
VIDE = Peinture(0x020203, usure=0)
LISERE = Peinture(0xD6D9DC, brille=0.8, usure=0.2)
B = 0.07  # largeur du cadre
H = 1.02
V = 1.0 - 2 * B - 0.008  # largeur du volet : un jour de 4 mm
VH = H - 2 * B - 0.008


def cadre(m):
    for z in (0, H - B):
        m.boite(0.045, 1.0, B, CADRE, at=(-0.0075, 0, z), b=0.008, pied=True)
    for s in (1, -1):
        m.boite(0.045, B, H - 2 * B, CADRE, at=(-0.0075, s * (0.5 - B / 2), B), b=0.006, pied=True)
    # Liseré de métal usé sur l'arête intérieure : un voleur le trouve au moindre rai de lumière.
    for z in (B - 0.017, H - B + 0.003):
        m.boite(0.004, 1.0 - 2 * B + 0.028, 0.014, LISERE, at=(0.0165, 0, z), b=0, pied=True)
    for s in (1, -1):
        m.boite(0.004, 0.014, H - 2 * B - 0.006, LISERE, at=(0.0165, s * (0.5 - B + 0.010), B + 0.003), b=0, pied=True)


def volet(m):
    """Coin bas de charnière à l'origine : le volet va de y = 0 à V, de z = 0 à VH."""
    for z in (0, VH - 0.04):
        m.boite(0.036, V, 0.04, ACIER_SOMBRE, at=(0, V / 2, z), b=0.005, pied=True)
    for y in (0.02, V / 2, V - 0.02):
        m.boite(0.034, 0.04 if y != V / 2 else 0.03, VH - 0.08, ACIER_SOMBRE, at=(0, y, 0.04), b=0, pied=True)
    n = 8
    pas = (VH - 0.08) / n
    for i in range(n):
        m.boite(0.012, V - 0.07, pas * 1.02, LAME, at=(0.002, V / 2, 0.04 + pas * (i + 0.5)), rot=(0, 34, 0), b=0)
    for y in (0.022, V - 0.022):
        for z in (0.022, VH - 0.022):
            m.cyl(0.016, 0.012, LAITON, at=(0.014, y, z), rot=(0, 90, 0), seg=8, b=0)
            m.boite(0.004, 0.022, 0.005, TROU, at=(0.027, y, z), rot=(40, 0, 0), b=0)


def noeuds():
    f = Modele(ombre=0.2, sol=False)
    cadre(f)
    f.boite(0.004, 1.0 - 2 * B + 0.01, H - 2 * B + 0.01, VIDE, at=(-0.026, 0, B - 0.005), b=0, pied=True, sans="x-")
    with f.pose((0.004, -V / 2, B + 0.004)):
        volet(f)

    o = Modele(ombre=0.2)
    cadre(o)
    # Les trous des quatre vis, laissés sur le cadre, et les pattes tordues qui tenaient le volet.
    for y in (-1, 1):
        for z in (B / 2, H - B / 2):
            o.cyl(0.018, 0.006, TROU, at=(0.012, y * (0.5 - B / 2), z), rot=(0, 90, 0), seg=8, b=0)
    for s, z, a in ((1, 0.66, 28), (-1, 0.44, -22)):
        o.boite(0.012, 0.06, 0.016, ACIER, at=(0.016, s * 0.425, z), rot=(a, 0, 0), b=0)
    # Posé de biais : le haut touche le mur, un seul coin porte au sol.
    with o.pose((0.27, 0.56, 0.008), (13, -15, 0)):
        volet(o)
    # Deux vis tombées.
    for x, y, a in ((0.16, 0.22, 20), (0.30, -0.12, 110)):
        o.cyl(0.010, 0.05, LAITON, at=(x, y, 0.010), rot=(90, 0, a), seg=6, b=0)
        o.cyl(0.017, 0.010, LAITON, at=(x, y, 0.017), rot=(90, 0, a), seg=8, b=0)
    return {"fermee": f, "ouverte": o}
