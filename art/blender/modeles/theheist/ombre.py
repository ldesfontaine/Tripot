"""Ombre : la capuche du voleur, une courte cape qui efface les épaules, une écharpe à deux pans. Rien dans le dos. Matraque souple."""

import math

from modeles.theheist.voleur import CAPUCHE
from tripot.armes import en_main
from tripot.corps import CAGOULE, DOUBLURE, ETOFFE, NOIR, TEINTE_SOMBRE, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume
from tripot.squelette import colonne

SQUELETTE = True
TRIANGLES = {"": 5000, "_bas": 2500, "matraque": 400}
NUIT = Peinture(0x39425A, usure=0.15)
BANDE = Peinture(0x565E72, usure=0.1)


def ombre(q):
    m = Modele(q, ombre=0.35)
    jambes(m, NUIT, r=0.94)
    chaussures(m, NOIR, Peinture(0x6A6E7A, usure=0.1), None)
    for c, s in (("g", 1), ("d", -1)):
        # Bandes serrées aux mollets : un pas qu'on n'entend pas.
        with m.lie(f"tibia_{c}"):
            for i, z in enumerate((0.170, 0.235, 0.300)):
                r = (0.066, 0.066, 0.070)[i]
                m.tour([(r - 0.012, z - 0.022), (r, z - 0.018), (r + 0.002, z + 0.018), (r - 0.012, z + 0.022)], BANDE, at=(-0.006, 0.092 * s, 0), rot=(0, 0, 0), seg=10)
    with m.lie(colonne):
        m.volume(Volume([S(0.76, 0.085, 0.13, 0.10), S(0.80, 0.112, 0.154, 0.122), S(0.88, 0.114, 0.152, 0.120)]), NUIT, tranches=2, tour=14, bouts=(0.02, 0))
        corps = Volume([S(0.820, 0.126, 0.166, 0.134), S(0.870, 0.122, 0.160, 0.128), S(0.945, 0.112, 0.144, 0.114), S(1.02, 0.114, 0.150, 0.116), S(1.12, 0.128, 0.180, 0.130), S(1.21, 0.120, 0.186, 0.128), S(1.268, 0.094, 0.142, 0.106), S(1.325, 0.064, 0.074, 0.076)])
        m.volume(corps, NUIT, tranches=9, tour=16)
        t = corps.en_z
        for z in (0.925, 0.958):
            m.volume(corps, NOIR, tranches=1, tour=16, t0=t(z - 0.014), t1=t(z + 0.014), dehors=0.007)
        m.boite(0.030, 0.070, 0.056, NOIR, at=(0.112, -0.055, 0.912), b=0.010)
    bras(m, NUIT, NOIR, r=0.94, poignet=BANDE, poings="d")
    # Courte cape : elle tombe des épaules en pointe, devant et derrière.
    def bord(a):
        return 0.055 * math.cos(2 * a) + 0.018 * math.cos(6 * a)

    cape = Volume([S(1.085, 0.178, 0.282, 0.184), S(1.150, 0.170, 0.284, 0.176), S(1.220, 0.152, 0.272, 0.158), S(1.278, 0.126, 0.222, 0.134), S(1.322, 0.094, 0.112, 0.102)])
    poids = lambda p: {"torse": 1.0} if abs(p.y) < 0.11 or p.z > 1.27 else {"torse": 0.45, "epaule_g" if p.y > 0 else "epaule_d": 0.25, "bras_g" if p.y > 0 else "bras_d": 0.30}
    with m.lie(poids):
        import bmesh

        n, k = (20, 4) if m.fin else (12, 2)
        for dedans in (0.0, -0.012):
            bm = bmesh.new()
            rangs = []
            for i in range(k + 1):
                u = i / k
                rang = []
                for j in range(n):
                    a = math.tau * j / n
                    v = cape.point(u, a, dedans)
                    v.z -= bord(a) * (1 - u) ** 2
                    rang.append(bm.verts.new(v))
                rangs.append(rang)
            for a, b in zip(rangs, rangs[1:]):
                for j in range(n):
                    f = [a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]]
                    bm.faces.new(f if dedans == 0 else f[::-1])
            m.ajoute(bm, ETOFFE if dedans == 0 else DOUBLURE, lisse=60, ouvert=True)
    # Deux pans d'écharpe dans le dos, menés par l'os du sac : ils traînent derrière chaque départ.
    with m.lie("sac"):
        for y, l, d in ((0.045, 0.40, 0.10), (-0.030, 0.30, 0.08)):
            m.tube([(-0.110, y * 0.5, 1.285), (-0.172, y, 1.235), (-0.198 - d * 0.3, y * 1.5, 1.235 - l * 0.55), (-0.196 - d, y * 2.0, 1.235 - l)], lambda t: 0.024 + 0.020 * t, TEINTE_SOMBRE, pas=6, rond=6, plat=0.22)
    peau = Peinture(0xE9B48E, usure=0)
    with m.lie("tete"):
        m.volume(TETE, CAGOULE, tranches=8, tour=14)
        with m.eclaire(0.35):
            m.applique(TETE, peau, -0.98, 0.98, 1.490, 1.606, e=0.005, n=3.0, nu=8, nv=2)
            m.boule(0.023, Peinture(0xDDA07A, usure=0), at=(0.154, 0, 1.504), ech=(0.8, 0.9, 1.1), seg=8)
    with m.lie(lambda p: {"cou": 0.6, "tete": 0.4} if p.z > 1.36 else {"torse": 0.5, "cou": 0.5}):
        m.volume(Volume([S(1.27, 0.090, 0.100, 0.09), S(1.42, 0.100, 0.098, 0.09)]), CAGOULE, tranches=1, tour=10)
    yeux(m, Peinture(0xFFFDF6, usure=0), peau, CAGOULE)
    ouvert = lambda t: 0.0 if t > 0.8599 else 1.05 * math.sin(min(1.0, (0.86 - t) / 0.62) * math.pi / 2) ** 0.62
    os_capuche = lambda p: {"tete": 1.0} if p.z > 1.40 else {"torse": 0.75, "cou": 0.25} if p.z < 1.31 else {"cou": 0.5, "tete": 0.5}
    with m.lie(os_capuche):
        ts = [0.10 + 0.76 * i / (8 if m.fin else 4) for i in range(9 if m.fin else 5)]
        m.coque(CAPUCHE, ouvert, ETOFFE, tour=14, ts=[0.0] + ts + ([0.93, 1.0] if m.fin else [1.0]))
        lisere = [CAPUCHE.point(t, ouvert(t), 0.002) for t in ts] + [CAPUCHE.point(t, -ouvert(t), 0.002) for t in ts[::-1][1:]]
        m.tube(lisere, 0.0135, TEINTE_SOMBRE, rond=5, brut=True)
        # La pointe de la capuche retombe : on la reconnaît de dos.
        m.tube([(-0.150, 0, 1.722), (-0.225, 0, 1.690), (-0.268, 0.010, 1.610), (-0.262, 0.016, 1.560)], lambda t: 0.062 * (1 - t) ** 0.7 + 0.012, ETOFFE, pas=5, rond=8)
    return m


def matraque():
    """Souple, gainée, bout rond. Tenue comme un manche : elle dépasse au-dessus du poing."""
    with en_main() as m, m.pose((0, 0, 0), (0, 22, 0)):
        gaine, liege = Peinture(0x3B3F4B, usure=0.35), Peinture(0xB5835A, usure=0.3)
        m.tour([(0, -0.085), (0.024, -0.082), (0.018, -0.060), (0.017, 0.050), (0.022, 0.064), (0.020, 0.074), (0.021, 0.200), (0.030, 0.300), (0.030, 0.350), (0.020, 0.378), (0, 0.386)], lambda p: liege if p.z < 0.055 else gaine, seg=10)
        for z in (0.082, 0.190):
            m.tour([(0.0215, z), (0.0245, z + 0.004), (0.0245, z + 0.016), (0.0215, z + 0.020)], Peinture(0xE8B04A, usure=0.2), seg=10)
        m.tore(0.028, 0.004, liege, at=(-0.010, 0, -0.106), rot=(90, 0, 0), seg=8, rond=3)
        m.repere("bout_arme", (0, 0, 0.36), (0, 0, 1))
    return m


def noeuds():
    return {"ombre": ombre(0), "ombre_bas": ombre(1), "matraque": matraque()}
