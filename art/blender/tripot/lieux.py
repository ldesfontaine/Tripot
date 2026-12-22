"""Morceaux d'architecture pour les arrière-plans : vus de loin, jamais touchés, donc très légers."""

import math

from .forme import Peinture

DOS = "x-"


def fenetre(m, y, z, l, h, cadre, vitre, x=0.0, volets=None, appui=None, croisee=True):
    """Fenêtre posée sur une façade tournée vers x : cadre, vitre, volets ouverts, appui."""
    with m.pose((x, y, z)):
        m.boite(0.10, l + 0.16, h + 0.16, cadre, at=(0.03, 0, h / 2), b=0, sans=DOS)
        m.boite(0.04, l, h, vitre, at=(0.075, 0, h / 2), b=0, sans="x- y- y+ z- z+")
        if croisee:
            m.boite(0.05, 0.06, h, cadre, at=(0.085, 0, h / 2), b=0, sans="x- z- z+")
            m.boite(0.05, l, 0.05, cadre, at=(0.085, 0, h * 0.66), b=0, sans="x- y- y+")
        if volets:
            for s in (1, -1):
                m.boite(0.06, l * 0.50, h + 0.06, volets, at=(0.05, (l * 0.78 + 0.06) * s, h / 2), b=0, sans=DOS)
        if appui:
            m.boite(0.24, l + 0.30, 0.09, appui, at=(0.09, 0, -0.10), b=0, sans=DOS)


def balcon(m, y, z, l, fer, dalle, x=0.0, p=0.75, n=7):
    """Balcon de fer forgé : dalle, consoles, barreaux, main courante."""
    with m.pose((x, y, z)):
        m.boite(p, l, 0.13, dalle, at=(p / 2, 0, -0.06), b=0, sans=DOS)
        for s in (1, -1):
            m.boite(p * 0.6, 0.12, 0.26, dalle, at=(p * 0.3, l * 0.38 * s, -0.25), b=0, sans="x- z+")
            m.boite(p, 0.035, 0.05, fer, at=(p / 2, (l / 2 - 0.03) * s, 0.92), b=0, sans=DOS)
        m.boite(0.05, l, 0.05, fer, at=(p - 0.03, 0, 0.92), b=0)
        m.boite(0.03, l, 0.03, fer, at=(p - 0.03, 0, 0.12), b=0, sans="x- z-")
        for i in range(n):
            m.boite(0.025, 0.03, 0.9, fer, at=(p - 0.03, l * (i / (n - 1) - 0.5) * 0.97, 0.45), b=0, sans="x- z- z+")


def souche(m, x, y, z, h, brique, pots, terre):
    """Souche de cheminée et ses pots."""
    l = 0.34 + 0.34 * pots
    m.boite(0.55, l, h, brique, at=(x, y, z), b=0, pied=True, sans="z-")
    m.boite(0.67, l + 0.12, 0.12, brique, at=(x, y, z + h - 0.22), b=0, sans="z-")
    for i in range(pots):
        m.tour([(0.13, 0), (0.10, 0.42), (0, 0.42)], terre, at=(x, y + (i - (pots - 1) / 2) * 0.34, z + h), seg=6, lisse=70, ouvert=True)


def toit_deux_pans(m, x, y, z, p, l, h, tuile, rive, debord=0.25):
    """Deux pans, faîtage parallèle à la façade (axe y)."""
    a = math.degrees(math.atan2(h, p / 2))
    long = math.hypot(h, p / 2) + debord
    for s in (1, -1):
        m.boite(long, l, 0.12, tuile, at=(x + s * (p / 4 + debord * 0.4), y, z + h / 2 - debord * 0.35 * math.sin(math.radians(a))), rot=(0, a * s, 0), b=0, sans="z-")
    m.boite(0.22, l, 0.14, rive, at=(x, y, z + h + 0.03), b=0, sans="z-")


def tunnel(m, feu):
    """Bouche de tunnel plaquée sur un mur : 3 m de large, profondeur peinte en trompe-l'œil. `feu` : couleur du signal."""
    m.sol = False
    beton, noir = Peinture(0x6C7378, usure=0.15), Peinture(0x10151A, usure=0)
    X = -0.09

    def arc(l, h, base, n=14):
        """Contour (y, z) d'une voûte en anse de panier."""
        pts = [(l / 2, base)] + [(l / 2 * math.cos(math.pi * i / n), base + h * 0.52 + h * 0.48 * math.sin(math.pi * i / n)) for i in range(n + 1)] + [(-l / 2, base)]
        return pts

    m.plaque(arc(2.96, 4.7, 0.0), 0.18, beton, at=(X, 0, 0), rot=(90, 0, 90), b=0)
    # Voussoirs : cinq anneaux qui rapetissent vers le point de fuite, de plus en plus sombres.
    for i, c in enumerate((0x3A444D, 0x2D363E, 0x222A31, 0x191F25, 0x11161B)):
        k = 0.88 * 0.70**i
        m.plaque(arc(2.96 * k, 4.7 * k, 1.35 * (1 - k / 0.88)), 0.008, Peinture(c, usure=0), at=(X + 0.176 + i * 0.004, 0, 0.0), rot=(90, 0, 90), b=0)
    fuite = 1.42
    for s in (1, -1):
        # Rails et câbles qui filent vers le fond.
        m.plaque([(0.60 * s, 0.02), (0.70 * s, 0.02), (0.075 * s, fuite - 0.10), (0.06 * s, fuite - 0.10)][:: s], 0.006, Peinture(0x8A949B, usure=0), at=(X + 0.200, 0, 0), rot=(90, 0, 90), b=0)
        for z in (2.3, 2.6):
            m.plaque([(1.30 * s, z), (1.30 * s, z + 0.06), (0.12 * s, fuite + 0.14 + (z - 2.3) * 0.1), (0.12 * s, fuite + 0.12 + (z - 2.3) * 0.1)][:: -s], 0.006, Peinture(0x4A5662, usure=0), at=(X + 0.200, 0, 0), rot=(90, 0, 90), b=0)
        for i in range(4):
            k = 0.74 * 0.64**i
            m.boite(0.01, 0.16 * k, 0.07 * k, Peinture(0xF5B864, lueur=1.6 * k + 0.3, usure=0), at=(X + 0.208, 1.18 * k * s, fuite + 1.75 * k), b=0, sans="x-")
    # Signal : tête noire à deux feux, un seul allumé.
    m.boite(0.10, 0.34, 0.74, noir, at=(X + 0.25, -1.62, 2.75), b=0.02)
    vert = feu == "vert"
    for z, c, on in ((2.92, 0x3CC96E, vert), (2.58, 0xE0483E, not vert)):
        m.cyl(0.105, 0.03, Peinture(c, lueur=3.0, usure=0) if on else Peinture(0x2A2F33, usure=0), at=(X + 0.295, -1.62, z), rot=(0, 90, 0), seg=10, b=0)
