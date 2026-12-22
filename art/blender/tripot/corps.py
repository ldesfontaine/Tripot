"""Morceaux communs aux personnages, dessinés dans la pose zéro (bras le long du corps) ; voir squelette.py."""

import math

from .forme import Peinture, Section as S, Volume, superellipse
from .squelette import colonne, membre

NOIR = Peinture(0x2C2C33, usure=0.2)
TISSU = Peinture(0x3B4252, usure=0.2)
SEMELLE = Peinture(0xF3E8DC, usure=0.1)
GANT = Peinture(0xF0E2D0, usure=0.1)
TEINTE = Peinture(0xF2F0F0, teinte=1, usure=0.0)
TEINTE_SOMBRE = Peinture(0x9A9A9A, teinte=1, usure=0.0)
# Étoffe de voleur : sombre et sourde, elle prend un peu la couleur du joueur sans le trahir dans l'ombre.
ETOFFE = Peinture(0x5C5F6B, teinte=0.55, usure=0.0)
DOUBLURE = Peinture(0x3E414C, teinte=0.55, usure=0.0)
CAGOULE = Peinture(0x26262E, usure=0)
BLANC = Peinture(0xFFFDF6, lueur=0.45, usure=0)
PUPILLE = Peinture(0x17111F, usure=0)
AMBRE = Peinture(0xFFD23F, usure=0)
METAL = Peinture(0xA9A4B8, brille=0.8)
PEAU = Peinture(0xF0C19C, usure=0)

TETE = Volume([
    S(1.375, 0.055, 0.060, 0.070, x=0.012), S(1.405, 0.112, 0.105, 0.098, x=0.008), S(1.455, 0.142, 0.134, 0.122), S(1.53, 0.152, 0.150, 0.150),
    S(1.60, 0.148, 0.150, 0.158), S(1.665, 0.122, 0.128, 0.138), S(1.708, 0.070, 0.075, 0.082), S(1.722, 0.012, 0.012, 0.012),
])


def jambes(m, tissu, r=1.0, ourlet=None):
    for c, s in (("g", 1), ("d", -1)):
        y = 0.092 * s
        t = lambda z, av, la, ar, x=0.0: S(z, av * r, la * r, ar * r, x=x, y=y)
        # Cuisse pleine, genou marqué devant, mollet derrière, et le tissu qui casse sur la chaussure.
        v = Volume([t(0.82, 0.090, 0.088, 0.104), t(0.72, 0.094, 0.090, 0.096), t(0.58, 0.078, 0.076, 0.074), t(0.47, 0.076, 0.069, 0.056, 0.004), t(0.40, 0.066, 0.063, 0.060), t(0.30, 0.056, 0.064, 0.076), t(0.205, 0.056, 0.058, 0.062), t(0.172, 0.068, 0.067, 0.068, 0.004), t(0.140, 0.060, 0.061, 0.060)])
        with m.lie(membre([(f"cuisse_{c}", 9), (f"tibia_{c}", 0.43)], 0.13)):
            m.volume(v, tissu, tranches=8 if m.fin else 6, tour=12)
        if ourlet:
            with m.lie(f"tibia_{c}"):
                m.cyl(0.070 * r, 0.042, ourlet, at=(0.002, y, 0.116), seg=10, b=0.012)


def chaussures(m, dessus, semelle, detail, haut=0.0):
    for c, s in (("g", 1), ("d", -1)):
        y = 0.092 * s
        pied = lambda p, c=c: f"orteils_{c}" if p.x > 0.12 else f"pied_{c}"
        with m.lie(pied):
            forme = [(x + 0.05, y + z * (1.08 if x > 0.02 else 0.94)) for x, z in superellipse(0.138, 0.058, 2.7, 12 if m.fin else 8)]
            m.plaque(forme, 0.034, semelle, b=0.008)
            v = Volume([S(0.028, 0.132, 0.053, 0.082, y=y, x=0.048, n=2.6), S(0.062, 0.130, 0.056, 0.082, y=y, x=0.046, n=2.5), S(0.092, 0.088, 0.053, 0.076, y=y, x=0.030), S(0.122, 0.052, 0.050, 0.060, y=y, x=0.006), S(0.150 + haut, 0.054, 0.054, 0.056, y=y, x=-0.004)])
            m.volume(v, dessus, tranches=4, tour=12)
            if m.fin and detail:
                for i in range(2):
                    m.boite(0.014, 0.062, 0.010, detail, at=(0.092 - i * 0.026, y, 0.088 + i * 0.012), rot=(0, 28, 0), b=0.004)


def bras(m, tissu, gant, r=1.0, poignet=None, poings="", tissu_bas=None):
    """`poings` : mains fermées, « d », « g » ou « gd ». `tissu_bas` : avant-bras nu ou d'une autre étoffe."""
    for c, s in (("g", 1), ("d", -1)):
        y = 0.175 * s
        t = lambda z, av, la, dy=0.0, x=0.0: S(z, av * r, la * r, y=y + dy * s, x=x)
        # Épaule ronde, coude marqué, plis au poignet.
        v = Volume([t(1.268, 0.052, 0.044, -0.022), t(1.232, 0.078, 0.068, -0.004), t(1.16, 0.073, 0.066), t(1.06, 0.060, 0.057), t(0.985, 0.064, 0.060, 0.0, -0.006), t(0.90, 0.060, 0.058), t(0.835, 0.050, 0.049), t(0.808, 0.060, 0.059), t(0.782, 0.050, 0.049)])
        with m.lie(membre([(f"bras_{c}", 9), (f"avantbras_{c}", 0.98)], 0.11)):
            if tissu_bas:
                m.volume(v, tissu, tranches=5, tour=12, t1=v.en_z(0.965))
                m.volume(v, tissu_bas, tranches=4, tour=12, t0=v.en_z(0.985), dehors=-0.006)
                m.cyl(0.071 * r, 0.036, tissu, at=(-0.006, y, 0.950), seg=10, b=0.010)
            else:
                m.volume(v, tissu, tranches=8 if m.fin else 6, tour=12)
        with m.lie(f"avantbras_{c}"):
            m.cyl(0.050 * r, 0.045, poignet or tissu, at=(0, y, 0.758), seg=10, b=0)
        with m.lie(f"main_{c}"):
            paume = Volume([S(0.765, 0.036, 0.030, y=y), S(0.735, 0.044, 0.030, y=y), S(0.695, 0.050, 0.029, y=y), S(0.665, 0.047, 0.026, y=y)])
            m.volume(paume, gant, tranches=2, tour=8)
            if c in poings:
                # Poing fermé sur une poignée : les doigts reviennent vers la paume.
                m.boite(0.098, 0.046, 0.044, gant, at=(0, y - 0.008 * s, 0.655), b=0.018)
                m.boite(0.094, 0.030, 0.052, gant, at=(0, y - 0.036 * s, 0.680), b=0)
                m.tube([(0.036, y - 0.004 * s, 0.728), (0.050, y - 0.030 * s, 0.712), (0.018, y - 0.050 * s, 0.706)], lambda t: 0.018 - 0.004 * t, gant, pas=2, rond=5)
                continue
            if m.fin:
                for x, l in ((0.031, 0.062), (0.0, 0.070), (-0.031, 0.060)):
                    m.tube([(x, y, 0.678), (x * 1.05, y - 0.004 * s, 0.678 - l * 0.6), (x * 1.0, y - 0.020 * s, 0.678 - l)], lambda t: 0.0185 - 0.005 * max(0, t - 0.6), gant, pas=2, rond=5)
            else:
                m.boite(0.092, 0.036, 0.075, gant, at=(0, y - 0.006 * s, 0.64), b=0.014)
            m.tube([(0.036, y - 0.004 * s, 0.728), (0.066, y - 0.016 * s, 0.700), (0.070, y - 0.022 * s, 0.668)], lambda t: 0.019 - 0.004 * t, gant, pas=2, rond=5)


def yeux(m, blanc, paupiere, sourcil, ecart=0.39, haut=1.545, rx=0.215, ry=0.040, biais=0.020):
    """Regard mi-clos : paupière sur le haut de l'œil, sourcil qui plonge vers le nez."""
    with m.lie("tete"), m.eclaire(0.3):
        for s in (1, -1):
            c = s * ecart
            m.applique(TETE, blanc, c - rx, c + rx, haut - ry, haut + ry, e=0.010, n=2.3, nu=6, nv=2)
            p = s * (ecart - 0.045)
            m.applique(TETE, PUPILLE, p - 0.098, p + 0.098, haut - 0.027, haut + 0.021, e=0.0145, n=2.0, nu=4, nv=4)
            m.applique(TETE, paupiere, c - rx * 1.08, c + rx * 1.08, haut + ry * 0.36, haut + ry * 1.25, e=0.0185, n=2.8, nu=4, nv=2)
            pts = [TETE.point(TETE.en_z(haut + ry * 1.22 + biais * k), s * a, 0.012) for a, k in ((ecart - rx * 1.05, -0.35), (ecart, 0.55), (ecart + rx * 1.15, 0.75))]
            m.tube(pts, lambda t: 0.0125 - 0.005 * t, sourcil, pas=3, rond=5)
