"""
Conduit de tôle, passage intérieur de 1,00 × 1,02 m, enveloppe de 1,12 × 1,08 m. Le sol intérieur est au niveau du
sol du jeu. Origine : au sol, au milieu du module. Nœuds (et leur cran `_bas`) :
`droit` (2,00 m, suivant l'axe avant), `coude` (1,12 × 1,12, entrée à l'arrière, sortie à gauche),
`bouche` (0,40 m, grande collerette à l'avant, où se pose la grille).
"""

import math

from tripot.forme import Modele, Peinture

TRIANGLES = 1800
TOLE = Peinture(0x929BA1, brille=0.45, usure=0.4)
BRIDE = Peinture(0x6E767D, brille=0.4, usure=0.55)
RIVET = Peinture(0xC3C8CC, brille=0.7, usure=0.3)
POUSSIERE = Peinture(0x8E8A80, usure=0)
TRACE = Peinture(0x545A62, usure=0)
JOUR = Peinture(0xBFD4E8, lueur=1.1, usure=0)
REFLET_JOUR = Peinture(0x8FA6BC, lueur=0.3, usure=0)
LI, HI = 0.50, 1.02  # demi-largeur et hauteur intérieures
E, EB = 0.045, 0.06  # tôle, et bride en relief


def cote(m, x0, x1, s):
    """Paroi de gauche (s = 1) ou de droite, de x0 à x1, avec ses deux plis en croix."""
    x, l = (x0 + x1) / 2, x1 - x0
    m.boite(l, E, HI, TOLE, at=(x, s * (LI + E / 2), 0), b=0, pied=True)
    if m.fin and l > 0.5:
        a = math.degrees(math.atan2(HI - 0.2, l - 0.12))
        d = math.hypot(HI - 0.2, l - 0.12)
        for k, ep in ((1, 0.012), (-1, 0.009)):
            m.boite(d, ep, 0.022, TOLE, at=(x, s * (LI + E), HI / 2), rot=(0, k * a, 0), b=0)


def dessus(m, x0, x1, large=2 * (LI + E)):
    m.boite(x1 - x0, large, E, TOLE, at=((x0 + x1) / 2, 0, HI), b=0, pied=True)


def sol(m, x0, x1, large=2 * LI):
    m.boite(x1 - x0, large, 0.008, BRIDE, at=((x0 + x1) / 2, 0, 0), b=0, pied=True, sans="z-")


def bride(m, x, l=0.06):
    """Cadre de jonction qui ceinture le conduit, à l'abscisse x."""
    for s in (1, -1):
        m.boite(l, EB, HI, BRIDE, at=(x, s * (LI + EB / 2), 0), b=0.008, pied=True)
    m.boite(l, 2 * (LI + EB), EB, BRIDE, at=(x, 0, HI), b=0.008, pied=True)
    if m.fin:
        for s in (1, -1):
            for z in (0.12, 0.51, 0.90):
                m.boite(0.028, 0.012, 0.028, RIVET, at=(x, s * (LI + EB - 0.006), z), b=0)
        for y in (-0.36, 0, 0.36):
            m.boite(0.028, 0.028, 0.012, RIVET, at=(x, y, HI + EB - 0.006), b=0)


def agrafes(m, xs):
    """Ce qu'on voit de l'intérieur : le joint du sol, les couvre-joints et leurs rivets."""
    for x in xs:
        m.boite(0.05, 2 * LI, 0.006, TOLE, at=(x, 0, 0.007), b=0, pied=True)
        for s in (1, -1):
            m.boite(0.05, 0.008, HI - 0.02, BRIDE, at=(x, s * (LI - 0.003), 0.01), b=0, pied=True)
        m.boite(0.05, 2 * LI - 0.02, 0.008, BRIDE, at=(x, 0, HI - 0.007), b=0, pied=True)
        if m.fin:
            for s in (1, -1):
                for z in (0.2, 0.55, 0.9):
                    m.boite(0.020, 0.012, 0.020, RIVET, at=(x, s * (LI - 0.008), z), b=0)


def poussiere(m, x, y, r, a=0.0):
    """Une nappe de poussière au bord du sol, de contour irrégulier."""
    pts = [(1.0, 0.0), (0.45, 0.42), (-0.15, 0.30), (-0.95, 0.38), (-0.70, -0.20), (0.10, -0.40), (0.60, -0.22)]
    m.plaque([(r * u, r * 0.7 * v) for u, v in pts], 0.0016, POUSSIERE, at=(x, y, 0.0078), rot=(0, 0, a), b=0)


def traces(m, liste):
    """Glissades de genoux : (x, y, longueur, largeur, angle)."""
    for k, (x, y, l, w, a) in enumerate(liste):
        m.plaque([(-l / 2, -w * 0.3), (-l * 0.1, -w / 2), (l / 2, -w * 0.15), (l * 0.42, w * 0.35), (-l * 0.2, w / 2)], 0.0012 + 0.0002 * k, TRACE, at=(x, y, 0.0079), rot=(0, 0, a), b=0)


def main_posee(m, x, y, a):
    """Une paume et le bout de quatre doigts dans la poussière."""
    with m.pose((x, y, 0.0078), (0, 0, a)):
        m.plaque([(-0.045, -0.018), (-0.020, -0.038), (0.022, -0.036), (0.034, 0.0), (0.022, 0.036), (-0.020, 0.038), (-0.045, 0.018)], 0.0018, POUSSIERE, b=0)
        for k, (u, v) in enumerate(((0.062, -0.034), (0.076, -0.011), (0.075, 0.013), (0.060, 0.036))):
            m.boite(0.017, 0.015, 0.0017, POUSSIERE, at=(u, v, 0), rot=(0, 0, 45), b=0, pied=True)


def rivets_bas(m, xs):
    for x in xs:
        for s in (1, -1):
            m.boite(0.022, 0.010, 0.022, RIVET, at=(x, s * (LI - 0.004), 0.05), b=0)


def droit(m):
    for x0, x1 in ((-0.94, -0.03), (0.03, 0.94)):
        for s in (1, -1):
            cote(m, x0, x1, s)
    dessus(m, -0.94, -0.03)
    dessus(m, 0.03, 0.94)
    sol(m, -1.0, 1.0)
    for x in (-0.97, 0.0, 0.97):
        bride(m, x)
    agrafes(m, (-0.62, 0.0, 0.62) if m.fin else (0.0,))
    if m.fin:
        rivets_bas(m, (-0.82, -0.42, -0.2, 0.2, 0.42, 0.82))
        for x, y, r, a in ((-0.78, 0.38, 0.17, 10), (-0.30, -0.40, 0.14, 175), (0.36, 0.41, 0.12, -8), (0.80, -0.36, 0.19, 190)):
            poussiere(m, x, y, r, a)
        traces(m, ((-0.45, 0.10, 0.50, 0.07, 3), (-0.38, -0.12, 0.34, 0.06, -5), (0.32, 0.08, 0.42, 0.055, -4), (0.52, -0.14, 0.26, 0.05, 6)))
        main_posee(m, 0.05, 0.22, 14)
        main_posee(m, 0.70, -0.20, -18)


def coude(m):
    R = LI + EB  # 0.56
    C = LI + EB / 2
    # Fond avant et flanc droit, pleins ; les ouvertures sont à l'arrière et à gauche.
    m.boite(E, 2 * LI, HI, TOLE, at=(LI + E / 2, 0, 0), b=0, pied=True)
    m.boite(2 * LI, E, HI, TOLE, at=(0, -(LI + E / 2), 0), b=0, pied=True)
    m.boite(LI + E + 0.50, LI + E + 0.50, E, TOLE, at=(E / 2, -E / 2, HI), b=0, pied=True)
    sol(m, -R, LI)
    m.boite(2 * LI, R - LI, 0.008, BRIDE, at=(0, (LI + R) / 2, 0), b=0, pied=True, sans="z-")
    # Quatre montants d'angle et les traverses des deux ouvertures.
    for x in (C, -C):
        for y in (C, -C):
            m.boite(EB, EB, HI + EB, BRIDE, at=(x, y, 0), b=0.008, pied=True)
    m.boite(EB, 2 * LI, EB, BRIDE, at=(-C, 0, HI), b=0.008, pied=True)
    m.boite(2 * LI, EB, EB, BRIDE, at=(0, C, HI), b=0.008, pied=True)
    # Renfort en diagonale sur le toit et plis en croix sur les flancs pleins : le coude se lit d'en haut.
    m.boite(1.36, 0.05, 0.012, BRIDE, at=(0, 0, HI + E), rot=(0, 0, 45), b=0)
    if m.fin:
        for k, ep in ((1, 0.012), (-1, 0.009)):
            m.boite(1.20, ep, 0.022, TOLE, at=(0, -(LI + E), HI / 2), rot=(0, k * 39, 0), b=0)
            m.boite(ep, 1.20, 0.022, TOLE, at=(LI + E, 0, HI / 2), rot=(k * 39, 0, 0), b=0)
        for k in range(-2, 3):
            m.boite(0.020, 0.020, 0.010, RIVET, at=(k * 0.17, k * 0.17, HI - 0.002), b=0)
        for x, y, r, a in ((0.32, -0.34, 0.20, 130), (0.36, 0.36, 0.11, 40), (-0.36, -0.38, 0.13, 20)):
            poussiere(m, x, y, r, a)
        traces(m, ((-0.20, 0.02, 0.40, 0.07, 20), (0.02, 0.22, 0.36, 0.06, 66)))
        main_posee(m, 0.14, -0.06, 50)


def bouche(m):
    for s in (1, -1):
        cote(m, -0.14, 0.14, s)
    dessus(m, -0.14, 0.14)
    sol(m, -0.2, 0.2)
    bride(m, -0.17)
    # Collerette : large, avec une lèvre qui reçoit la grille.
    bride(m, 0.17)
    for s in (1, -1):
        m.boite(0.02, 0.025, HI - 0.01, TOLE, at=(0.19, s * (LI + 0.012), 0), b=0, pied=True)
    m.boite(0.02, 2 * LI, 0.025, TOLE, at=(0.19, 0, HI - 0.012), b=0, pied=True)
    # Le jour entre par des ouïes dans le flanc droit, et se pose au sol.
    for z in (0.62, 0.70, 0.78):
        m.boite(0.20, 0.006, 0.022, JOUR, at=(0, -(LI - 0.001), z), b=0)
        m.boite(0.22, 0.020, 0.012, TOLE, at=(0, -(LI - 0.009), z + 0.022), rot=(-25, 0, 0), b=0)
    if m.fin:
        for y in (-0.36, -0.24, -0.12):
            m.plaque([(-0.11, -0.022), (0.10, -0.030), (0.12, 0.024), (-0.09, 0.030)], 0.0015, REFLET_JOUR, at=(0.02, y, 0.0078), b=0)
        poussiere(m, 0.0, 0.40, 0.13, 200)


def noeuds():
    out = {}
    for nom, f in (("droit", droit), ("coude", coude), ("bouche", bouche)):
        for q, suffixe in ((0, ""), (1, "_bas")):
            m = out[nom + suffixe] = Modele(q=q, ombre=0.45)
            f(m)
    return out
