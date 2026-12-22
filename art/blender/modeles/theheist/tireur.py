"""Tireur : grand et fin, casquette à longue visière, queue de cheval, col montant, brassard clair. Fusil long à impulsions, lampe sous le canon."""

import math

from tripot.armes import COQUE, GRIS, NOIR, ORANGE, crosse, en_main
from tripot.corps import PEAU, TEINTE, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume, superellipse
from tripot.squelette import colonne

SQUELETTE = True
TRIANGLES = {"": 5000, "_bas": 2500, "fusil": 900}
VESTE, SOMBRE = Peinture(0x4E6A86, usure=0.2), Peinture(0x333F52, usure=0.2)
CUIR = Peinture(0x2F2D35, usure=0.4, brille=0.3)
CLAIR = Peinture(0xF6F0DE, usure=0.1)
CHEVEUX = Peinture(0x5A3524, usure=0)


def tireur(q):
    m = Modele(q, ombre=0.35)
    jambes(m, SOMBRE, r=0.90)
    chaussures(m, CUIR, Peinture(0x17161A, usure=0.4), None, haut=0.05)
    for c, s in (("g", 1), ("d", -1)):
        # Bottes hautes : la jambe reste une ligne.
        with m.lie(f"tibia_{c}"):
            m.volume(Volume([S(0.150, 0.060, 0.058, 0.062, y=0.092 * s), S(0.260, 0.060, 0.062, 0.074, y=0.092 * s), S(0.375, 0.069, 0.066, 0.070, y=0.092 * s), S(0.392, 0.074, 0.071, 0.074, y=0.092 * s)]), CUIR, tranches=3, tour=10)
    with m.lie(colonne):
        m.volume(Volume([S(0.75, 0.08, 0.125, 0.10), S(0.80, 0.108, 0.150, 0.120), S(0.90, 0.108, 0.146, 0.116)]), SOMBRE, tranches=2, tour=14, bouts=(0.02, 0))
        # Veste courte, taille serrée, épaules étroites.
        buste = Volume([S(0.835, 0.128, 0.176, 0.138), S(0.880, 0.122, 0.164, 0.128), S(0.960, 0.106, 0.138, 0.108), S(1.07, 0.122, 0.166, 0.122), S(1.160, 0.128, 0.186, 0.130), S(1.225, 0.112, 0.180, 0.122), S(1.270, 0.088, 0.130, 0.098), S(1.325, 0.062, 0.070, 0.070)])
        m.volume(buste, VESTE, tranches=9, tour=16)
        t = buste.en_z
        m.volume(buste, CUIR, tranches=1, tour=16, t0=t(0.930), t1=t(0.972), dehors=0.008)
        m.boite(0.018, 0.050, 0.046, Peinture(0xE0A64A, brille=0.8), at=(0.118, 0, 0.950), b=0.006)
        # Fermeture de biais, poche de chargeurs, plus haute que large.
        if m.fin:
            m.tube([(0.112, 0.035, 0.985), (0.132, 0.030, 1.08), (0.136, 0.010, 1.18), (0.098, -0.010, 1.262)], 0.007, CLAIR, pas=5, rond=4)
        for y in (0.115, 0.062) if m.fin else ():
            m.boite(0.036, 0.044, 0.095, SOMBRE, at=(0.108 - y * 0.15, y, 0.862), rot=(0, 0, 18 if y > 0.1 else 8), b=0.008)
    with m.lie("torse"):
        # Bretelle du fusil, en travers du torse.
        m.tube([(-0.105, 0.085, 1.250), (0.000, 0.098, 1.292), (0.094, 0.070, 1.225), (0.134, -0.005, 1.120), (0.112, -0.090, 1.010), (0.020, -0.146, 0.965), (-0.100, -0.080, 1.030), (-0.136, 0.020, 1.150)], 0.017, CUIR, pas=13 if m.fin else 10, rond=4, plat=0.4, ferme=True)
    with m.lie(lambda p: {"torse": 0.55, "cou": 0.45}):
        # Col montant, ouvert devant.
        col = Volume([S(1.235, 0.098, 0.122, 0.112), S(1.300, 0.092, 0.098, 0.100), S(1.385, 0.106, 0.108, 0.112)])
        m.coque(col, lambda t: 0.42, VESTE, e=0.014, tranches=4, tour=14)
        m.volume(Volume([S(1.26, 0.058, 0.060, 0.062), S(1.40, 0.060, 0.060, 0.062)]), PEAU, tranches=1, tour=10)
    bras(m, VESTE, CUIR, r=0.92, poignet=SOMBRE, poings="d")
    with m.lie("bras_g"):
        # Le brassard, large et clair : on le voit avant le reste. Un filet à la couleur du joueur.
        m.tour([(0.0640, 1.050), (0.0735, 1.054), (0.0760, 1.148), (0.0690, 1.152)], CLAIR, at=(0, 0.175, 0), seg=14)
        m.tour([(0.0765, 1.088), (0.0772, 1.112)], TEINTE, at=(0, 0.175, 0), seg=14)
    with m.lie("tete"):
        with m.eclaire(0.35):
            m.volume(TETE, PEAU, tranches=8, tour=14)
        m.coque(TETE_CHEVEUX, lambda t: 1.15, CHEVEUX, e=0.02, z0=0.16, z1=0.62, tranches=3, tour=12)
        m.boule(0.024, Peinture(0xE09A72, usure=0), at=(0.156, 0, 1.500), ech=(0.9, 0.9, 1.0), seg=8)
        for s in (1, -1) if m.fin else ():
            m.boule(0.028, PEAU, at=(-0.005, 0.150 * s, 1.518), ech=(0.8, 0.5, 1.2), seg=6)
            m.tube([(0.142, 0.085 * s, 1.440), (0.152, 0.045 * s, 1.428), (0.156, 0.0, 1.430)], 0.0065, Peinture(0xB56B50, usure=0), pas=2, rond=4)
        # Casquette souple : calotte basse, visière longue qui coupe la silhouette.
        calot = Volume([S(1.596, 0.166, 0.166, 0.172), S(1.650, 0.166, 0.168, 0.174), S(1.705, 0.138, 0.144, 0.152), S(1.738, 0.080, 0.086, 0.094), S(1.748, 0.012, 0.012, 0.012)])
        m.volume(calot, VESTE, tranches=6, tour=16)
        m.tour([(0.1705, 1.600), (0.1745, 1.602), (0.1740, 1.628), (0.1690, 1.630)], TEINTE, seg=18, ech=(1, 1, 1))
        m.plaque([(x + 0.205, y) for x, y in superellipse(0.135, 0.112, 2.3, 16)], 0.015, SOMBRE, at=(0, 0, 1.612), rot=(0, 7, 0), b=0.005)
        m.boule(0.014, SOMBRE, at=(0, 0, 1.750), seg=6)
    # Queue de cheval, portée par l'os du sac : elle retarde sur les à-coups.
    with m.lie(lambda p: {"tete": 1.0} if p.x > -0.185 and p.z > 1.50 else {"tete": 0.55, "sac": 0.45}):
        m.tore(0.030, 0.012, TEINTE, at=(-0.172, 0, 1.585), rot=(0, 68, 0), seg=10, rond=5)
        m.tube([(-0.150, 0, 1.590), (-0.215, 0, 1.585), (-0.262, 0.004, 1.500), (-0.262, 0.010, 1.390), (-0.235, 0.004, 1.300)], lambda t: 0.026 + 0.026 * math.sin(math.pi * min(1, t * 1.25)) ** 0.8 - 0.020 * t, CHEVEUX, pas=8, rond=7)
    yeux(m, Peinture(0xFFFDF6, usure=0), PEAU, CHEVEUX, haut=1.536, rx=0.19, ry=0.034, biais=0.010)
    return m


TETE_CHEVEUX = Volume([
    S(1.375, 0.06, 0.066, 0.080), S(1.405, 0.12, 0.112, 0.112), S(1.455, 0.150, 0.144, 0.140), S(1.53, 0.160, 0.158, 0.166),
    S(1.60, 0.156, 0.158, 0.172), S(1.665, 0.130, 0.136, 0.148), S(1.708, 0.078, 0.083, 0.090), S(1.735, 0.012, 0.012, 0.012),
])


def fusil():
    """Un mètre de long : crosse ajourée, corps clair, canon fin, bouche orange, lampe dessous."""
    with en_main() as m:
        crosse(m, NOIR)
        m.boite(0.300, 0.046, 0.066, COQUE, at=(0.085, 0, 0.072), b=0.012)
        m.boite(0.120, 0.050, 0.030, NOIR, at=(0.060, 0, 0.040), b=0.006)
        m.tore(0.030, 0.006, NOIR, at=(0.038, 0, 0.006), rot=(90, 0, 0), arc=(190, 360), seg=12, rond=3)
        # Crosse d'épaule : deux tiges et une plaque.
        m.boite(0.190, 0.026, 0.024, NOIR, at=(-0.155, 0, 0.086), b=0.005)
        m.boite(0.170, 0.022, 0.020, NOIR, at=(-0.150, 0, 0.022), rot=(0, 10, 0), b=0.004)
        m.boite(0.034, 0.038, 0.120, ORANGE, at=(-0.250, 0, 0.046), b=0.010)
        # Garde-main, canon à bobines, bouche.
        m.boite(0.220, 0.048, 0.052, NOIR, at=(0.330, 0, 0.066), b=0.012, haut=(0.96, 0.8))
        m.cyl(0.0135, 0.330, GRIS, at=(0.420, 0, 0.076), rot=(0, 90, 0), seg=10, b=0)
        for x in (0.485, 0.550, 0.615):
            m.cyl(0.022, 0.022, COQUE, at=(x, 0, 0.076), rot=(0, 90, 0), seg=8, b=0)
        m.cyl(0.021, 0.050, ORANGE, at=(0.720, 0, 0.076), rot=(0, 90, 0), seg=10, b=0.005)
        # Pile à impulsions, lunette.
        m.boite(0.070, 0.036, 0.120, GRIS, at=(0.135, 0, -0.005), rot=(0, -12, 0), b=0.008)
        m.boite(0.010, 0.038, 0.060, Peinture(0x7FE3F2, lueur=1.6, usure=0), at=(0.174, 0, -0.010), rot=(0, -12, 0), b=0)
        m.tour([(0, -0.085), (0.021, -0.085), (0.015, -0.035), (0.015, 0.040), (0.024, 0.085), (0, 0.080)], NOIR, at=(0.090, 0, 0.142), rot=(0, 90, 0), seg=10)
        for x in (0.050, 0.130):
            m.boite(0.016, 0.020, 0.030, NOIR, at=(x, 0, 0.114), b=0)
        # La lampe, sous le canon.
        m.tour([(0, -0.055), (0.019, -0.055), (0.019, 0.030), (0.029, 0.055), (0.029, 0.075), (0, 0.070)], NOIR, at=(0.500, 0, 0.026), rot=(0, 90, 0), seg=12)
        m.cyl(0.0225, 0.006, Peinture(0xFFF3D0, lueur=3.6, usure=0), at=(0.571, 0, 0.026), rot=(0, 90, 0), seg=12, b=0)
        m.boite(0.050, 0.022, 0.034, NOIR, at=(0.470, 0, 0.050), b=0)
        m.repere("bout_arme", (0.775, 0, 0.076))
        m.repere("bout_lampe", (0.582, 0, 0.026))
    return m


def noeuds():
    return {"tireur": tireur(0), "tireur_bas": tireur(1), "fusil": fusil()}
