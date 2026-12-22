"""Voleur : sweat à capuche à la couleur du joueur, masque, sac à dos. Un accessoire par joueur."""

import math

from tripot.corps import BLANC, CAGOULE, GANT, METAL, NOIR, SEMELLE, TEINTE, TEINTE_SOMBRE, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume, superellipse
from tripot.squelette import colonne


CAPUCHE = Volume([S(1.275, 0.108, 0.140, 0.135), S(1.33, 0.140, 0.158, 0.160), S(1.42, 0.160, 0.176, 0.178), S(1.53, 0.168, 0.184, 0.200), S(1.64, 0.160, 0.170, 0.222), S(1.715, 0.118, 0.122, 0.205), S(1.755, 0.03, 0.03, 0.125, x=-0.03)])


def voleur(q):
    m = Modele(q, ombre=0.35)
    pantalon = Peinture(0x5A6E94, usure=0.2)
    jambes(m, pantalon, ourlet=Peinture(0x44557A, usure=0.25))
    chaussures(m, TEINTE, SEMELLE, SEMELLE)
    with m.lie(colonne):
        m.volume(Volume([S(0.76, 0.085, 0.13, 0.10), S(0.80, 0.115, 0.158, 0.125), S(0.88, 0.118, 0.158, 0.125)]), pantalon, tranches=2, tour=14, bouts=(0.02, 0))
        # Le sweat bouffe au-dessus de la ceinture, serre la taille, s'ouvre aux épaules.
        corps = Volume([S(0.838, 0.124, 0.160, 0.132), S(0.875, 0.146, 0.182, 0.152), S(0.935, 0.136, 0.168, 0.138), S(1.00, 0.122, 0.154, 0.122), S(1.09, 0.134, 0.176, 0.132), S(1.165, 0.142, 0.198, 0.142), S(1.225, 0.124, 0.194, 0.134), S(1.268, 0.096, 0.146, 0.108), S(1.325, 0.066, 0.076, 0.078)])
        m.volume(corps, TEINTE, tranches=9, tour=16)
        m.volume(Volume([S(0.80, 0.122, 0.162, 0.130), S(0.825, 0.130, 0.170, 0.138), S(0.85, 0.128, 0.168, 0.136)]), TEINTE_SOMBRE, tranches=2, tour=16)
        m.applique(corps, TEINTE_SOMBRE, -0.98, 0.98, 0.875, 0.985, e=0.010, n=5, nu=6, nv=2)
    bras(m, TEINTE, GANT, poignet=TEINTE_SOMBRE)

    # La tête, dans l'ombre de la capuche : une cagoule sombre, une bande de peau, un regard en coin.
    peau = Peinture(0xE9B48E, usure=0)
    with m.lie("tete"):
        m.volume(TETE, CAGOULE, tranches=8, tour=14)
        with m.eclaire(0.35):
            m.applique(TETE, peau, -0.98, 0.98, 1.490, 1.606, e=0.005, n=3.0, nu=8, nv=2)
            m.boule(0.023, Peinture(0xDDA07A, usure=0), at=(0.154, 0, 1.504), ech=(0.8, 0.9, 1.1), seg=8)
    with m.lie(lambda p: {"cou": 0.6, "tete": 0.4} if p.z > 1.36 else {"torse": 0.5, "cou": 0.5}):
        m.volume(Volume([S(1.27, 0.090, 0.100, 0.09), S(1.42, 0.100, 0.098, 0.09)]), CAGOULE, tranches=1, tour=10)
    yeux(m, Peinture(0xFFFDF6, lueur=0.3, usure=0), peau, CAGOULE)
    ouvert = lambda t: 0.0 if t > 0.8599 else 1.05 * math.sin(min(1.0, (0.86 - t) / 0.62) * math.pi / 2) ** 0.62
    os_capuche = lambda p: {"tete": 1.0} if p.z > 1.40 else {"torse": 0.75, "cou": 0.25} if p.z < 1.31 else {"cou": 0.5, "tete": 0.5}
    with m.lie(os_capuche):
        ts = [0.10 + 0.76 * i / (8 if m.fin else 4) for i in range(9 if m.fin else 5)]
        m.coque(CAPUCHE, ouvert, TEINTE, tour=14, ts=[0.0] + ts + ([0.93, 1.0] if m.fin else [1.0]))
        lisere = [CAPUCHE.point(t, ouvert(t), 0.002) for t in ts] + [CAPUCHE.point(t, -ouvert(t), 0.002) for t in ts[::-1][1:]]
        m.tube(lisere, 0.0135, TEINTE_SOMBRE, rond=5, brut=True)
    with m.lie("torse"):
        for s in (1, -1):
            m.tube([(0.128, 0.045 * s, 1.262), (0.148, 0.050 * s, 1.21), (0.146, 0.047 * s, 1.155)], 0.0065, SEMELLE, pas=2, rond=4)
            # Bretelles.
            m.tube([(-0.12, 0.100 * s, 1.235), (-0.02, 0.112 * s, 1.292), (0.090, 0.112 * s, 1.235), (0.142, 0.108 * s, 1.13), (0.10, 0.145 * s, 1.00), (-0.08, 0.150 * s, 0.97)], 0.023, NOIR, pas=7, rond=5, plat=0.32)
    with m.lie("sac"):
        toile = Peinture(0x4A4038, usure=0.35)
        m.boite(0.165, 0.265, 0.300, toile, at=(-0.200, 0, 1.075), b=0.045, haut=(0.86, 0.9))
        m.boite(0.180, 0.275, 0.095, Peinture(0x5E5145, usure=0.4), at=(-0.198, 0, 1.198), b=0.035, haut=(0.82, 0.9))
        m.boite(0.050, 0.190, 0.120, toile, at=(-0.290, 0, 1.010), b=0.02)
        # Le rabat prend la couleur du joueur : c'est ce qu'on suit des yeux quand un copain file devant.
        m.boite(0.014, 0.150, 0.050, TEINTE, at=(-0.290, 0, 1.190), rot=(0, 5, 0), b=0.005)
        if m.fin:
            m.tore(0.030, 0.007, NOIR, at=(-0.215, 0, 1.248), rot=(90, 0, 0), arc=(0, 180), seg=12, rond=5)
            for s in (1, -1):
                m.boite(0.012, 0.022, 0.085, METAL, at=(-0.291, 0.085 * s, 1.165), rot=(0, 5, 0), b=0.004)
    return m


def accessoires(q):
    """Un par joueur, posé sur la capuche : on se reconnaît même à couleurs proches."""
    out = {}

    def acc(nom):
        m = Modele(q, ombre=0.2, sol=False)
        out[nom] = m
        return m

    m = acc("acc_casque")
    with m.lie("tete"):
        m.tore(0.192, 0.017, NOIR, at=(-0.03, 0, 1.560), rot=(0, 90, 0), arc=(90, 270), seg=26, rond=6, ech=(1.08, 1, 1))
        for s in (1, -1):
            m.cyl(0.062, 0.048, NOIR, at=(-0.03, 0.172 * s, 1.545), rot=(-90 * s, 0, 0), seg=16, b=0.014)
            m.cyl(0.042, 0.010, TEINTE, at=(-0.03, 0.216 * s, 1.545), rot=(-90 * s, 0, 0), seg=14)
    # Un élastique qui suit la capuche, sauf devant l'ouverture où il est tendu.
    tour = lambda z, n=16: [CAPUCHE.point(CAPUCHE.en_z(z + 0.02 * math.cos(math.tau * i / n)), math.tau * i / n, 0.008) for i in range(n)]
    m = acc("acc_lunettes")
    with m.lie("tete"):
        m.tube(tour(1.650), 0.015, NOIR, rond=5, ferme=True, brut=True)
        for s in (1, -1):
            m.cyl(0.050, 0.045, METAL, at=(0.135, 0.056 * s, 1.672), rot=(0, 74, 14 * s), seg=16, b=0.010)
            m.cyl(0.037, 0.010, Peinture(0xE8893A, brille=1, usure=0), at=(0.176, 0.066 * s, 1.684), rot=(0, 74, 14 * s), seg=14)
    m = acc("acc_visiere")
    with m.lie("tete"):
        v = Volume([S(1.625, 0.176, 0.186, 0.236), S(1.70, 0.158, 0.164, 0.236), S(1.758, 0.092, 0.098, 0.176), S(1.782, 0.012, 0.012, 0.05, x=-0.03)])
        m.volume(v, SEMELLE, tranches=6, tour=16, bouts=(0, 0.004))
        m.plaque([(x + 0.215, y) for x, y in superellipse(0.120, 0.120, 2.5, 18)], 0.016, NOIR, at=(0, 0, 1.660), rot=(0, 9, 0), b=0.005)
        m.boule(0.016, TEINTE, at=(-0.045, 0, 1.784), seg=8)
    m = acc("acc_foulard")
    foulard = Peinture(0xFFB02E, usure=0.1)
    with m.lie("torse"):
        # Deux tours lâches, pas un anneau : plus bas devant, relevé dans la nuque.
        for r, z, h, k in ((1.0, 1.262, 0.030, 0.0), (0.93, 1.300, 0.018, 0.9)):
            pts = [(r * (0.142 if math.cos(a) > 0 else 0.150) * math.cos(a) - 0.004, r * 0.150 * math.sin(a), z - h * math.cos(a) + 0.008 * math.sin(3 * a + k)) for a in (math.tau * i / 12 for i in range(12))]
            m.tube(pts, lambda t, k=k: 0.034 + 0.006 * math.sin(math.tau * 2 * t + k), foulard, rond=6, ferme=True, brut=True)
    with m.lie("sac"):
        m.boule(0.036, foulard, at=(-0.172, 0.05, 1.315), seg=8)
        for y, l in ((0.085, 0.27), (0.030, 0.21)):
            m.tube([(-0.180, 0.055, 1.310), (-0.305, y, 1.255), (-0.330, y * 1.4, 1.255 - l)], lambda t: 0.024 + 0.020 * t, foulard, pas=6, rond=6, plat=0.28)
    m = acc("acc_oreilles")
    with m.lie("tete"):
        for s in (1, -1):
            for k, p, dx in ((1.0, TEINTE, 0), (0.60, TEINTE_SOMBRE, 0.026)):
                m.plaque([(-0.062 * k, 0), (0.062 * k, 0), (0.014 * k, 0.140 * k), (-0.014 * k, 0.140 * k)], 0.044 if k == 1 else 0.012, p, at=(-0.035 + dx, 0.094 * s, 1.680 + (0 if k == 1 else 0.014)), rot=(90, 0, 90) if s > 0 else (90, 0, 90), b=0.010 if k == 1 else 0.003)
    m = acc("acc_frontale")
    with m.lie("tete"):
        m.tube(tour(1.640), 0.013, Peinture(0xF07A32), rond=5, ferme=True, brut=True)
        m.boite(0.060, 0.092, 0.066, NOIR, at=(0.180, 0, 1.665), rot=(0, -10, 0), b=0.014)
        m.cyl(0.027, 0.014, Peinture(0xFFF0CC, lueur=2.6, usure=0), at=(0.206, 0, 1.670), rot=(0, 80, 0), seg=14)
        m.boite(0.040, 0.080, 0.050, NOIR, at=(-0.232, 0, 1.63), b=0.012)
    return out


SQUELETTE = True


def noeuds():
    return {"voleur": voleur(0), "voleur_bas": voleur(1), **accessoires(0)}
