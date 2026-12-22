"""Portes, grilles et coffres posés contre un mur : le mur est le plan x = 0, tout avance vers x. Aucun ne perce vraiment
le mur : ce qu'on voit derrière une porte ouverte est peint en trompe-l'œil."""

import math

from .forme import Peinture

DOS = "x-"


def mur_perce(m, l, h, r, cz, e, p, x=0.0, n=14):
    """Plaque l × h percée d'un rond de rayon r, centré à la hauteur cz."""
    for s in (1, -1):
        arc = [(s * r * math.sin(math.pi * i / n), cz - r * math.cos(math.pi * i / n)) for i in range(n + 1)]
        c = [(0, 0), (s * l / 2, 0), (s * l / 2, h), (0, h)] + arc[::-1]
        m.plaque(c[::s], e, p, at=(x, 0, 0), rot=(90, 0, 90), b=0)


def voyant_sortie(m, y, z, ouvert, x=0.0):
    """Bloc de sortie : bonhomme et flèche verts si c'est ouvert, barre rouge sinon."""
    m.boite(0.10, 0.62, 0.26, Peinture(0x23282D, usure=0.2), at=(x + 0.05, y, z), b=0.012, sans=DOS)
    c = Peinture(0x35C46A, lueur=2.2, usure=0) if ouvert else Peinture(0xD8402F, lueur=1.7, usure=0)
    m.boite(0.012, 0.56, 0.20, c, at=(x + 0.104, y, z), b=0, sans=DOS)
    clair = Peinture(0xF4FFF6, lueur=2.4, usure=0)
    X = x + 0.114
    if ouvert:
        m.boite(0.008, 0.18, 0.045, clair, at=(X, y - 0.05, z), b=0, sans=DOS)
        m.plaque([(y - 0.13, z - 0.075), (y - 0.13, z + 0.075), (y - 0.23, z)], 0.008, clair, at=(X - 0.004, 0, 0), rot=(90, 0, 90), b=0)
        m.boule(0.026, clair, at=(X, y + 0.17, z + 0.055), ech=(0.3, 1, 1), seg=8)
        m.boite(0.008, 0.045, 0.085, clair, at=(X, y + 0.17, z - 0.012), rot=(18, 0, 0), b=0)
        for a in (30, -35):
            m.boite(0.008, 0.020, 0.075, clair, at=(X, y + 0.17 - math.sin(math.radians(a)) * 0.04, z - 0.062), rot=(a, 0, 0), b=0)
    else:
        m.boite(0.008, 0.36, 0.06, clair, at=(X, y, z), b=0, sans=DOS)


def fuite(m, l, h, tons, x=0.004, base=0.0, serre=0.80, monte=0.10):
    """Couloir en trompe-l'œil : rectangles emboîtés, du plus proche au plus loin."""
    for i, c in enumerate(tons):
        k = serre**i
        b = base + (h * monte) * (1 - k) * 2.2
        m.boite(0.006, l * k, h * k, c, at=(x + i * 0.004, 0, b + h * k / 2), b=0, sans=DOS)
