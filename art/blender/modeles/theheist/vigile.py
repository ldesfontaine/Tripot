"""Vigile : uniforme, casquette, bandes claires, moustache. Lampe et pistolet-scanner à part."""

from tripot.corps import AMBRE, PEAU, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume, superellipse
from tripot.squelette import colonne


def vigile(q):
    m = Modele(q, ombre=0.35)
    marine, nuit = Peinture(0x41588A, usure=0.15), Peinture(0x3A445E, usure=0.2)
    cuir = Peinture(0x34323A, usure=0.4, brille=0.3)
    jambes(m, nuit, r=1.08)
    chaussures(m, cuir, Peinture(0x17161A, usure=0.4), None, haut=0.05)
    with m.lie(colonne):
        m.volume(Volume([S(0.75, 0.09, 0.14, 0.11), S(0.80, 0.125, 0.168, 0.135), S(0.90, 0.132, 0.172, 0.138)]), nuit, tranches=2, tour=14, bouts=(0.02, 0))
        # Carrure large, taille prise par la ceinture.
        buste = Volume([S(0.865, 0.136, 0.172, 0.138), S(0.92, 0.140, 0.174, 0.138), S(1.00, 0.146, 0.184, 0.136), S(1.09, 0.162, 0.212, 0.148), S(1.17, 0.160, 0.226, 0.156), S(1.232, 0.132, 0.216, 0.142), S(1.275, 0.098, 0.150, 0.108), S(1.335, 0.062, 0.066, 0.070)])
        m.volume(buste, marine, tranches=9, tour=16)
        # Ceinture, boucle, radio, étui.
        m.volume(Volume([S(0.862, 0.148, 0.188, 0.152), S(0.910, 0.152, 0.190, 0.152)]), cuir, tranches=1, tour=16)
        m.boite(0.020, 0.062, 0.052, Peinture(0xE0A64A, brille=0.8), at=(0.148, 0, 0.886), b=0.006)
        m.boite(0.060, 0.055, 0.110, cuir, at=(0.01, 0.200, 0.872), b=0.012)
        if m.fin:
            m.cyl(0.007, 0.085, cuir, at=(0.022, 0.212, 0.925), seg=6)
        m.boite(0.085, 0.045, 0.120, cuir, at=(0.02, -0.202, 0.850), b=0.014)
        # Bandes ambre : devant, dos, on le reconnaît sans voir sa casquette.
        for z in (1.020, 1.105):
            t0, t1 = buste.en_z(z - 0.017), buste.en_z(z + 0.017)
            m.volume(buste, AMBRE, tranches=1, tour=16, t0=t0, t1=t1, dehors=0.006 if m.fin else 0.014)
        for s in (1, -1):
            m.boite(0.070, 0.090, 0.014, AMBRE, at=(-0.005, 0.152 * s, 1.276), rot=(-22 * s, 0, 0), b=0.004)
        # Plastron, cravate, col à pointes, insigne. Contours dans le plan de la poitrine : x descend, y à gauche.
        chemise, cravate = Peinture(0xF1EEE8, usure=0), Peinture(0x7E2B2F, usure=0.15)
        with m.pose((0.093, 0, 1.300), (0, 60, 0)):
            m.plaque([(-0.02, 0.060), (-0.02, -0.060), (0.075, -0.034), (0.128, 0.0), (0.075, 0.034)], 0.024, chemise, b=0.003)
            m.boite(0.034, 0.036, 0.020, cravate, at=(0.020, 0, 0.032), b=0.006, haut=(0.8, 0.9))
            m.plaque([(0.030, 0.012), (0.030, -0.012), (0.118, -0.025), (0.146, 0.0), (0.118, 0.025)], 0.016, cravate, at=(0, 0, 0.016), b=0.004)
            for s in (1, -1):
                m.plaque([(-0.030, 0.012 * s), (0.034, 0.034 * s), (0.020, 0.078 * s), (-0.040, 0.082 * s)][:: s], 0.014, chemise, at=(0, 0, 0.020), rot=(-12 * s, 0, 0), b=0.003)
        m.boite(0.014, 0.050, 0.058, Peinture(0xFFC23E, brille=0.8), at=(0.150, 0.112, 1.160), rot=(0, 0, 34), b=0.006)
        m.volume(Volume([S(1.275, 0.084, 0.100, 0.100), S(1.350, 0.078, 0.080, 0.086)]), chemise, tranches=1, tour=14)
        m.volume(Volume([S(1.30, 0.062, 0.064, 0.066), S(1.40, 0.062, 0.062, 0.066)]), PEAU, tranches=1, tour=12)
    bras(m, marine, cuir, r=1.10, poignet=nuit)
    for c, s in (("g", 1), ("d", -1)):
        with m.lie(f"bras_{c}"):
            m.tour([(0.0735, 1.072), (0.0790, 1.074), (0.0815, 1.108), (0.0760, 1.110)], AMBRE, at=(0, 0.175 * s, 0), seg=12)

    with m.lie("tete"):
        with m.eclaire(0.35):
            m.volume(TETE, PEAU, tranches=8, tour=14)
        cheveux = Peinture(0x3A2A28, usure=0)
        m.coque(TETE_CHEVEUX, lambda t: 1.35, cheveux, e=0.02, z0=0.18, z1=0.62, tranches=3, tour=12)
        m.boule(0.031, Peinture(0xE09A72, usure=0), at=(0.158, 0, 1.494), ech=(0.9, 0.95, 1.0), seg=10)
        for s in (1, -1):
            m.boule(0.030, PEAU, at=(-0.005, 0.150 * s, 1.518), ech=(0.8, 0.5, 1.2), seg=8)
            # Moustache : une expression, même de loin.
            m.tube([(0.156, 0.004 * s, 1.464), (0.148, 0.040 * s, 1.460), (0.124, 0.074 * s, 1.438)], lambda t: 0.017 - 0.011 * t, cheveux, pas=3, rond=5)
        # Casquette.
        calot = Volume([S(1.605, 0.168, 0.168, 0.172), S(1.650, 0.170, 0.170, 0.175), S(1.668, 0.196, 0.196, 0.196), S(1.700, 0.202, 0.202, 0.198, x=0.004), S(1.735, 0.170, 0.170, 0.165, x=0.006), S(1.748, 0.09, 0.09, 0.09, x=0.006)])
        m.volume(calot, marine, tranches=6, tour=16)
        m.cyl(0.176, 0.034, cuir, at=(0, 0, 1.606), seg=16, b=0.004)
        m.tour([(0.1785, 1.638), (0.1785, 1.648)], AMBRE, seg=16)
        m.plaque([(x + 0.150, y) for x, y in superellipse(0.074, 0.118, 2.4, 14)], 0.014, cuir, at=(0.018, 0, 1.612), rot=(0, 9, 0), b=0.005)
        m.boite(0.018, 0.058, 0.058, Peinture(0xFFC23E, brille=0.8), at=(0.196, 0, 1.692), rot=(0, 8, 0), b=0.008, haut=(1, 0.7))
    yeux(m, Peinture(0xFFFDF6, usure=0), PEAU, cheveux, haut=1.536, rx=0.19, ry=0.034, biais=0.014)
    return m


TETE_CHEVEUX = Volume([
    S(1.375, 0.06, 0.066, 0.080, x=0.0), S(1.405, 0.12, 0.112, 0.112), S(1.455, 0.150, 0.142, 0.136), S(1.53, 0.160, 0.158, 0.164),
    S(1.60, 0.156, 0.158, 0.170), S(1.665, 0.130, 0.136, 0.148), S(1.708, 0.078, 0.083, 0.090), S(1.735, 0.012, 0.012, 0.012),
])


def outils(q):
    """Lampe (main gauche) et pistolet-scanner (main droite) : dans l'axe de l'avant-bras."""
    lampe = Modele(q, ombre=0.2, sol=False)
    with lampe.lie("main_g"), lampe.pose((0.0, 0.150, 0.690), (0, 180, 0)):
        p = Peinture(0x2B2433, usure=0.5, brille=0.4)
        lampe.tour([(0, -0.09), (0.021, -0.09, 0.005), (0.021, 0.07), (0.036, 0.105, 0.004), (0.036, 0.135, 0.004), (0.028, 0.135), (0, 0.130)], p, seg=14)
        lampe.cyl(0.028, 0.008, Peinture(0xFFF0C4, lueur=3.4, usure=0), at=(0, 0, 0.129), seg=14)
        lampe.cyl(0.0225, 0.014, Peinture(0xFFB02E, usure=0.2), at=(0, 0, 0.045), seg=14)
    scanner = Modele(q, ombre=0.2, sol=False)
    # Tenu à bout de bras, canon dans l'axe de l'avant-bras.
    with scanner.lie("main_d"), scanner.pose((0.012, -0.160, 0.690), (0, 180, 0)):
        c, o = Peinture(0xE9E2EE, usure=0.3), Peinture(0x2B2433, usure=0.4)
        scanner.boite(0.052, 0.046, 0.215, c, at=(-0.060, 0, 0.070), b=0.012)
        scanner.boite(0.060, 0.056, 0.050, o, at=(-0.060, 0, 0.185), b=0.012, haut=(1.25, 1.25))
        scanner.boite(0.050, 0.044, 0.010, Peinture(0xFF5A4A, lueur=3.0, usure=0), at=(-0.060, 0, 0.212), b=0.003)
        scanner.boite(0.100, 0.036, 0.046, o, at=(0.000, 0, 0.012), rot=(0, 14, 0), b=0.010)
        scanner.boite(0.012, 0.036, 0.075, Peinture(0xFFB02E, usure=0), at=(-0.090, 0, 0.075), b=0.004)
    return {"lampe": lampe, "scanner": scanner}


SQUELETTE = True


def noeuds():
    return {"vigile": vigile(0), "vigile_bas": vigile(1), **outils(0)}
