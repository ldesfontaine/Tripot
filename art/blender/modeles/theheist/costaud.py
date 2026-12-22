"""Costaud : large et bas sur pattes, casque rond, gilet épais, épaulières, genouillères, lampe d'épaule. Canon court à air."""

from tripot.armes import COQUE, GRIS, NOIR, ORANGE, crosse, en_main
from tripot.corps import PEAU, TEINTE, TETE, bras, chaussures, jambes, yeux
from tripot.forme import Modele, Peinture, Section as S, Volume, superellipse
from tripot.squelette import colonne

SQUELETTE = True
TRIANGLES = {"": 5000, "_bas": 2500, "canon": 900}
TISSU, GILET = Peinture(0x5C6652, usure=0.2), Peinture(0x353C3E, usure=0.35)
CUIR = Peinture(0x2D2B2E, usure=0.4, brille=0.3)
CASQUE = Peinture(0x44504C, usure=0.45, brille=0.4)
POIL = Peinture(0x3A2A28, usure=0)


def costaud(q):
    m = Modele(q, ombre=0.35)
    jambes(m, TISSU, r=1.24)
    chaussures(m, CUIR, Peinture(0x17161A, usure=0.4), None, haut=0.06)
    for c, s in (("g", 1), ("d", -1)):
        with m.lie(f"tibia_{c}"):
            m.boite(0.050, 0.120, 0.150, GILET, at=(0.076, 0.096 * s, 0.412), rot=(0, 4, 0), b=0.020)
            if m.fin:
                m.boite(0.060, 0.076, 0.050, CASQUE, at=(0.086, 0.096 * s, 0.420), b=0)
    with m.lie(colonne):
        m.volume(Volume([S(0.75, 0.10, 0.155, 0.12), S(0.80, 0.142, 0.196, 0.150), S(0.90, 0.150, 0.200, 0.156)]), TISSU, tranches=2, tour=14, bouts=(0.02, 0))
        ventre = Volume([S(0.860, 0.158, 0.204, 0.158), S(0.930, 0.172, 0.212, 0.160), S(1.02, 0.176, 0.222, 0.162), S(1.12, 0.172, 0.246, 0.166), S(1.20, 0.150, 0.248, 0.156), S(1.262, 0.112, 0.180, 0.120), S(1.330, 0.078, 0.086, 0.084)])
        m.volume(ventre, TISSU, tranches=2, tour=14, t0=ventre.en_z(1.20))
        # Gilet : une coque épaisse, plaques devant et derrière, bandes de couleur du joueur aux flancs.
        gilet = Volume([S(0.905, 0.176, 0.214, 0.172, n=2.8), S(0.930, 0.196, 0.232, 0.188, n=2.8), S(1.04, 0.202, 0.238, 0.194, n=2.8), S(1.15, 0.196, 0.236, 0.196, n=2.8), S(1.225, 0.168, 0.206, 0.176, n=2.6), S(1.262, 0.130, 0.170, 0.140, n=2.4)])
        m.volume(gilet, GILET, tranches=6 if m.fin else 4, tour=16)
        t = gilet.en_z
        m.volume(gilet, TEINTE, tranches=1, tour=16, t0=t(0.968), t1=t(1.004), dehors=0.007)
        for s in (1, -1):
            m.boite(0.050, 0.096, 0.110, GILET, at=(0.200, 0.062 * s, 1.072), rot=(0, 0, 10 * s), b=0.014)
            if m.fin:
                m.boite(0.012, 0.100, 0.036, CASQUE, at=(0.222, 0.063 * s, 1.108), rot=(0, 0, 10 * s), b=0, sans="x-")
        m.volume(Volume([S(0.850, 0.172, 0.214, 0.170), S(0.900, 0.176, 0.216, 0.172)]), CUIR, tranches=1, tour=16)
        m.boite(0.024, 0.076, 0.056, Peinture(0xB0B6BC, brille=0.8), at=(0.176, 0, 0.875), b=0.008)
        for y in (0.212, -0.217):
            m.boite(0.090, 0.056, 0.120, CUIR, at=(0.0, y, 0.850), b=0.014 if m.fin else 0)
    # Dans le dos, une couverture roulée au-dessus du sac : la carrure se lit aussi de profil.
    with m.lie("sac"):
        m.boite(0.120, 0.330, 0.250, GILET, at=(-0.235, 0, 1.080), b=0.026)
        m.cyl(0.075, 0.460, TISSU, at=(-0.215, 0.230, 1.262), rot=(90, 0, 0), seg=10, b=0.016 if m.fin else 0)
        for y in (0.130, -0.130) if m.fin else ():
            m.boite(0.166, 0.030, 0.166, CUIR, at=(-0.215, y, 1.262), b=0)
    # Épaulières : la carrure, même à contre-jour.
    for c, s in (("g", 1), ("d", -1)):
        with m.lie(lambda p, c=c: {f"epaule_{c}": 0.45, f"bras_{c}": 0.55}):
            m.boule(0.136, GILET, at=(-0.002, 0.212 * s, 1.200), rot=(-28 * s, 0, 0), ech=(1.0, 0.86, 0.80), seg=12, coupe=(-0.30, 1))
            if m.fin:
                m.volume(Volume([S(1.128, 0.108, 0.080, 0.108, y=0.226 * s), S(1.156, 0.116, 0.088, 0.116, y=0.226 * s)]), CASQUE, tranches=1, tour=10)
    bras(m, TISSU, CUIR, r=1.42, poignet=CUIR, poings="d")
    with m.lie("torse"):
        # La lampe d'épaule gauche : large, basse, elle ouvre la silhouette.
        m.boite(0.120, 0.090, 0.090, NOIR, at=(0.020, 0.150, 1.335), b=0.018)
        m.cyl(0.056, 0.036, COQUE, at=(0.072, 0.150, 1.337), rot=(0, 90, 0), seg=12, b=0)
        m.cyl(0.046, 0.008, Peinture(0xFFF3D0, lueur=3.6, usure=0), at=(0.103, 0.150, 1.337), rot=(0, 90, 0), seg=12, b=0)
        m.boite(0.060, 0.060, 0.060, NOIR, at=(0.000, 0.150, 1.275), b=0.008)
        m.repere("bout_lampe", (0.115, 0.150, 1.337))
    with m.lie(colonne):
        m.volume(Volume([S(1.27, 0.084, 0.092, 0.090), S(1.40, 0.086, 0.088, 0.088)]), PEAU, tranches=1, tour=12)
    with m.lie("tete"):
        with m.eclaire(0.35):
            m.volume(TETE, PEAU, tranches=8, tour=14)
        # Mâchoire carrée, nez, moustache.
        m.boite(0.100, 0.150, 0.062, PEAU, at=(0.072, 0, 1.418), b=0.028)
        m.boule(0.034, Peinture(0xE09A72, usure=0), at=(0.158, 0, 1.494), ech=(0.9, 1.05, 0.95), seg=6)
        for s in (1, -1):
            m.tube([(0.160, 0.004 * s, 1.458), (0.150, 0.044 * s, 1.452), (0.122, 0.082 * s, 1.418)], lambda t: 0.021 - 0.012 * t, POIL, pas=3, rond=5)
        # Casque rond, bord qui déborde, couvre-nuque, jugulaire.
        dome = Volume([S(1.560, 0.186, 0.190, 0.196), S(1.610, 0.190, 0.194, 0.200), S(1.680, 0.170, 0.174, 0.182), S(1.735, 0.110, 0.114, 0.120), S(1.756, 0.014, 0.014, 0.014)])
        m.volume(dome, CASQUE, tranches=6, tour=16)
        m.tour([(0.186, 1.566), (0.216, 1.558, 0.005), (0.214, 1.578, 0.005), (0.190, 1.592)], CASQUE, seg=16)
        m.volume(dome, TEINTE, tranches=1, tour=16, t0=dome.en_z(1.640), t1=dome.en_z(1.668), dehors=0.005)
        nuque = Volume([S(1.435, 0.150, 0.158, 0.172), S(1.500, 0.168, 0.172, 0.186), S(1.575, 0.180, 0.184, 0.196)])
        m.coque(nuque, lambda t: 1.75, CASQUE, e=0.016, tranches=4, tour=12)
        for s in (1, -1) if m.fin else ():
            m.boite(0.050, 0.020, 0.110, CUIR, at=(0.030, 0.158 * s, 1.500), rot=(-4 * s, 14, 0), b=0)
        # Lunettes de protection relevées sur le front.
        m.plaque([(x, y) for x, y in superellipse(0.040, 0.120, 3.0, 10)], 0.018, NOIR, at=(0.205, 0, 1.618), rot=(0, 72, 0), b=0.006)
        m.plaque([(x, y) for x, y in superellipse(0.028, 0.104, 3.0, 10)], 0.008, Peinture(0x7E97A2, brille=0.9, usure=0), at=(0.219, 0, 1.623), rot=(0, 72, 0), b=0)
    yeux(m, Peinture(0xFFFDF6, usure=0), PEAU, POIL, haut=1.532, rx=0.18, ry=0.030, biais=0.022)
    return m


def canon():
    """Court et gros : fût de 13 cm, réservoir d'air dessous, manomètre."""
    with en_main() as m:
        crosse(m, NOIR, h=0.120)
        m.boite(0.180, 0.084, 0.100, GRIS, at=(-0.010, 0, 0.090), b=0.018)
        m.boite(0.060, 0.074, 0.084, NOIR, at=(-0.112, 0, 0.088), b=0.022)
        m.tour([(0.050, 0.0), (0.066, 0.0), (0.066, 0.250), (0.078, 0.262), (0.078, 0.322), (0.070, 0.330), (0.052, 0.330), (0.050, 0.0)], COQUE, at=(0.080, 0, 0.092), rot=(0, 90, 0), seg=16, anneau=True)
        m.cyl(0.051, 0.010, Peinture(0x14171A, usure=0), at=(0.200, 0, 0.092), rot=(0, 90, 0), seg=16, b=0)
        m.tour([(0.0785, 0.274), (0.081, 0.278), (0.081, 0.316), (0.0785, 0.320)], ORANGE, at=(0.080, 0, 0.092), rot=(0, 90, 0), seg=18)
        # Bonbonne d'air : c'est elle que tient la main gauche.
        m.tour([(0, 0.0), (0.024, 0.004), (0.036, 0.022), (0.036, 0.190), (0.018, 0.214), (0, 0.218)], ORANGE, at=(0.100, 0, -0.006), rot=(0, 90, 0), seg=14)
        m.boite(0.050, 0.050, 0.034, NOIR, at=(0.290, 0, 0.014), b=0.006)
        m.cyl(0.026, 0.016, NOIR, at=(-0.010, 0.042, 0.108), rot=(-90, 0, 0), seg=12, b=0.004)
        m.cyl(0.019, 0.004, Peinture(0xF4F1E6, lueur=0.7, usure=0), at=(-0.010, 0.057, 0.108), rot=(-90, 0, 0), seg=12, b=0)
        m.tube([(-0.060, -0.030, 0.050), (-0.050, -0.060, 0.010), (0.040, -0.050, -0.020), (0.105, -0.010, -0.006)], 0.010, NOIR, pas=6, rond=5)
        m.repere("bout_arme", (0.420, 0, 0.092))
    return m


def noeuds():
    return {"costaud": costaud(0), "costaud_bas": costaud(1), "canon": canon()}
