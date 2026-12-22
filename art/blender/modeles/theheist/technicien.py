"""Technicien : salopette bouffante, cheveux en bataille, lunettes relevées, foulard sur le nez, sac à outils sur la hanche. Pistolet court à fléchettes."""

import math

from tripot.armes import COQUE, GRIS, NOIR, ORANGE, crosse, en_main
from tripot.corps import TEINTE, TEINTE_SOMBRE, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume
from tripot.squelette import colonne

SQUELETTE = True
TRIANGLES = {"": 5000, "_bas": 2500, "pistolet": 700}
TOILE = Peinture(0x4F6B8C, usure=0.25)
TOILE_SOMBRE = Peinture(0x3B5270, usure=0.25)
CUIR = Peinture(0x7A5234, usure=0.4)
CHEVEUX = Peinture(0x2E2422, usure=0)
PEAU = Peinture(0xC98E66, usure=0)
METAL = Peinture(0xC2C8CE, brille=0.8)


def technicien(q):
    m = Modele(q, ombre=0.35)
    # Jambes larges, ourlets roulés haut sur des chaussures montantes.
    jambes(m, TOILE, r=1.20)
    for c, s in (("g", 1), ("d", -1)):
        with m.lie(f"tibia_{c}"):
            m.cyl(0.092, 0.064, TOILE_SOMBRE, at=(0.0, 0.092 * s, 0.140), seg=10, b=0)
    chaussures(m, CUIR, Peinture(0x2A2A2E, usure=0.3), None, haut=0.03)
    with m.lie(colonne):
        m.volume(Volume([S(0.735, 0.10, 0.150, 0.115), S(0.79, 0.140, 0.186, 0.150), S(0.88, 0.140, 0.180, 0.146), S(0.960, 0.126, 0.162, 0.128)]), TOILE, tranches=3, tour=14, bouts=(0.02, 0))
        pull = Volume([S(0.900, 0.128, 0.160, 0.130), S(0.98, 0.122, 0.154, 0.122), S(1.08, 0.132, 0.174, 0.130), S(1.165, 0.136, 0.192, 0.136), S(1.225, 0.118, 0.186, 0.128), S(1.268, 0.092, 0.142, 0.104), S(1.325, 0.070, 0.078, 0.078)])
        m.volume(pull, TEINTE, tranches=5, tour=14)
        # Bavette et sa poche, bretelles croisées dans le dos.
        m.applique(pull, TOILE, -0.86, 0.86, 0.945, 1.160, e=0.014, n=6, nu=5, nv=2)
        if m.fin:
            m.applique(pull, TOILE_SOMBRE, -0.46, 0.46, 1.040, 1.125, e=0.022, n=6, nu=3, nv=1)
        m.applique(pull, TOILE, math.pi - 0.95, math.pi + 0.95, 0.945, 1.040, e=0.012, n=6, nu=5, nv=1)
        t = pull.en_z
        m.volume(Volume([S(0.905, 0.146, 0.184, 0.150), S(0.945, 0.140, 0.176, 0.144)]), CUIR, tranches=1, tour=16)
    with m.lie("torse"):
        for s in (1, -1):
            m.tube([(0.126, 0.074 * s, 1.150), (0.104, 0.088 * s, 1.235), (0.000, 0.098 * s, 1.290), (-0.104, 0.070 * s, 1.225), (-0.140, 0.010 * s, 1.120), (-0.134, -0.056 * s, 1.030)], 0.021, TOILE_SOMBRE, pas=8 if m.fin else 6, rond=4, plat=0.32)
            if m.fin:
                m.boite(0.010, 0.024, 0.024, METAL, at=(0.146, 0.074 * s, 1.140), b=0)
    # Le sac à outils : une bosse franche sur la hanche gauche, des manches qui dépassent.
    with m.lie(lambda p: {"bassin": 1.0}):
        with m.pose((-0.030, 0.222, 0.800), (6, 0, 4)):
            m.boite(0.230, 0.110, 0.185, CUIR, at=(0, 0, 0), b=0.026 if m.fin else 0)
            m.boite(0.240, 0.118, 0.070, Peinture(0x925F3C, usure=0.4), at=(0, 0.004, 0.064), b=0.018 if m.fin else 0)
            m.boite(0.020, 0.014, 0.050, METAL, at=(0.0, 0.064, 0.036), b=0.004)
            m.cyl(0.013, 0.150, ORANGE, at=(0.072, -0.010, 0.070), rot=(0, 10, 0), seg=6, b=0)
            if m.fin:
                m.cyl(0.011, 0.120, GRIS, at=(0.030, 0.012, 0.080), rot=(8, -6, 0), seg=6, b=0)
            if m.fin:
                m.tore(0.024, 0.010, GRIS, at=(-0.040, 0, 0.190), rot=(90, 0, 0), arc=(-50, 230), seg=9, rond=4)
            if m.fin:
                m.boite(0.020, 0.012, 0.110, GRIS, at=(-0.040, 0, 0.120), b=0.003)
        if m.fin:
            m.tube([(-0.02, 0.165, 0.915), (0.10, 0.118, 0.930), (0.142, 0, 0.930), (0.10, -0.118, 0.930), (0, -0.165, 0.915)], 0.012, CUIR, pas=8, rond=4)
        # Rouleau de fil à droite.
        if m.fin:
            m.tore(0.052, 0.022, ORANGE, at=(0.010, -0.196, 0.852), rot=(90, 0, 8), seg=10, rond=4)
    # Manches retroussées ; au poignet gauche, le bracelet à impulsion.
    bras(m, TEINTE, Peinture(0x4A4A52, usure=0.2), r=1.02, poignet=PEAU, poings="dg", tissu_bas=PEAU)
    with m.lie("avantbras_g"):
        m.tour([(0.050, 0.772), (0.066, 0.776), (0.066, 0.846), (0.052, 0.850)], NOIR, at=(0, 0.175, 0), seg=12)
        m.tour([(0.0665, 0.800), (0.0690, 0.802), (0.0690, 0.822), (0.0665, 0.824)], Peinture(0x7FE3F2, lueur=1.5, usure=0), at=(0, 0.175, 0), seg=12)
        m.boite(0.050, 0.030, 0.050, GRIS, at=(0.0, 0.232, 0.812), b=0.008)
        m.repere("bout_impulsion", (0, 0.250, 0.812), (0, 1, 0))
    with m.lie(lambda p: {"cou": 0.6, "tete": 0.4} if p.z > 1.36 else {"torse": 0.6, "cou": 0.4}):
        m.volume(Volume([S(1.27, 0.060, 0.062, 0.064), S(1.41, 0.062, 0.062, 0.064)]), PEAU, tranches=1, tour=10)
        # Col du pull.
        if m.fin:
            m.tore(0.088, 0.022, TEINTE_SOMBRE, at=(0.0, 0, 1.305), rot=(0, 8, 0), ech=(1, 1.05, 1), seg=14, rond=4)
    with m.lie("tete"):
        with m.eclaire(0.35):
            m.volume(TETE, PEAU, tranches=8, tour=14)
        for s in (1, -1) if m.fin else ():
            m.boule(0.030, PEAU, at=(-0.005, 0.150 * s, 1.518), ech=(0.8, 0.5, 1.2), seg=6)
        # Foulard : le bas du visage et un nœud dans la nuque.
        bas = Volume([S(1.340, 0.100, 0.096, 0.098), S(1.385, 0.142, 0.128, 0.122), S(1.450, 0.160, 0.148, 0.140), S(1.505, 0.166, 0.156, 0.154)])
        m.volume(bas, TEINTE_SOMBRE, tranches=3, tour=12)
        m.plaque([(-0.090, 0), (0.090, 0), (0.0, -0.090)], 0.016, TEINTE_SOMBRE, at=(0.130, 0, 1.392), rot=(90, 0, 90), b=0.004)
        # Cheveux en bataille : une masse, puis des mèches qui cassent le contour.
        m.coque(COIFFE, lambda t: 1.10 - 0.95 * max(0, t - 0.35) / 0.65, CHEVEUX, e=0.03, z0=0.10, z1=1.0, tranches=4, tour=12)
        for a, z, l, d in ((0.0, 1.705, 0.10, 20), (0.7, 1.712, 0.11, 35), (-0.8, 1.708, 0.10, 30), (1.7, 1.690, 0.10, 55), (-1.7, 1.692, 0.105, 50), (2.6, 1.670, 0.10, 62), (-2.5, 1.676, 0.11, 60), (3.14, 1.700, 0.10, 45))[:: 1 if m.fin else 2]:
            r = 0.105 if z > 1.70 else 0.125
            m.tour([(0, -0.02), (0.044, 0.0), (0.030, l * 0.5), (0, l)], CHEVEUX, at=(r * math.cos(a) - 0.01, r * math.sin(a), z - 0.03), rot=(0, d, math.degrees(a)), seg=5, lisse=70)
        # Lunettes relevées : deux gros hublots sur le front.
        tour = [COIFFE.point(COIFFE.en_z(1.640 - 0.030 * math.cos(a)), a, 0.006) for a in (math.tau * i / 12 for i in range(12))]
        m.tube(tour, 0.016, CUIR, rond=4, ferme=True, brut=True)
        for s in (1, -1):
            m.cyl(0.050, 0.052, METAL, at=(0.128, 0.056 * s, 1.638), rot=(0, 66, 13 * s), seg=12, b=0)
            m.cyl(0.040, 0.008, Peinture(0x8FD0DE, brille=1, usure=0), at=(0.176, 0.067 * s, 1.660), rot=(0, 66, 13 * s), seg=12, b=0)
        if m.fin:
            m.boite(0.020, 0.040, 0.016, METAL, at=(0.164, 0, 1.640), b=0.004)
    yeux(m, Peinture(0xFFFDF6, usure=0), PEAU, CHEVEUX, haut=1.546, rx=0.20, ry=0.040, biais=0.004)
    return m


COIFFE = Volume([
    S(1.440, 0.150, 0.150, 0.150), S(1.53, 0.158, 0.164, 0.176), S(1.60, 0.160, 0.170, 0.186), S(1.665, 0.142, 0.154, 0.168), S(1.715, 0.092, 0.104, 0.114), S(1.738, 0.014, 0.014, 0.014),
])


def pistolet():
    """Court, barillet de fléchettes, bouche orange."""
    with en_main() as m:
        crosse(m, CUIR, h=0.110)
        m.boite(0.170, 0.038, 0.046, COQUE, at=(0.050, 0, 0.066), b=0.010)
        m.boite(0.060, 0.042, 0.026, NOIR, at=(-0.010, 0, 0.082), b=0.006)
        m.tore(0.026, 0.005, NOIR, at=(0.034, 0, 0.014), rot=(90, 0, 0), arc=(190, 360), seg=12, rond=4)
        m.cyl(0.042, 0.052, GRIS, at=(0.062, 0, 0.052), rot=(0, 90, 0), seg=12, b=0.008)
        for i in range(6):
            a = math.tau * i / 6
            m.cyl(0.0085, 0.012, ORANGE, at=(0.112, 0.027 * math.cos(a), 0.052 + 0.027 * math.sin(a)), rot=(0, 90, 0), seg=6, b=0)
        m.cyl(0.016, 0.100, NOIR, at=(0.125, 0, 0.074), rot=(0, 90, 0), seg=10, b=0)
        m.cyl(0.022, 0.030, ORANGE, at=(0.215, 0, 0.074), rot=(0, 90, 0), seg=10, b=0.005)
        m.boite(0.012, 0.008, 0.016, NOIR, at=(0.200, 0, 0.096), b=0)
        m.repere("bout_arme", (0.250, 0, 0.074))
    return m


def noeuds():
    return {"technicien": technicien(0), "technicien_bas": technicien(1), "pistolet": pistolet()}
