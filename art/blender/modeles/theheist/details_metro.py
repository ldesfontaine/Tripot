"""
Petits détails du métro, un nœud par pièce, tous posés sans collision par `details-metro.ts`.
Murales : le mur est le plan x = 0, tout avance vers x, moins de 30 cm. Suspendues : l'origine est le crochet, tout pend dessous.
Les repères se lisent en silhouette : la station est dans la pénombre.
"""

import math

from tripot.couleurs import ACIER, ACIER_SOMBRE, BOIS, CREME, FONTE, JAUNE, LAITON, PLASTIQUE_NOIR
from tripot.forme import Modele, Peinture, superellipse

TRIANGLES = 2600
OMBRE = 0.25
R = math.radians
FOND = "x-"
P = lambda c, **k: Peinture(c, **{"usure": 0.15, **k})
BLANC, BLEU, ORANGE, GRIS = P(0xECE8DE), P(0x2563A8), P(0xD4622A), P(0x59666F)
VERT = P(0x5F706A, usure=0.3)
TUBE = P(0xEAF6FF, lueur=2.0, usure=0)
OUT = {}


def piece(f):
    OUT[f.__name__] = f
    return f


# --- Repères suspendus ----------------------------------------------------------------------------------------


def parapluie(c, c2):
    def f(m):
        # Ouvert, tête en haut, pendu par la pointe : huit pans, baleines, poignée recourbée.
        n, r = 8, 0.62
        import bmesh

        for dessous in (0, 1):
            bm = bmesh.new()
            rang = []
            for k, (rr, z) in enumerate(((0.0, -0.10), (0.32, -0.155), (r, -0.34))):
                rang.append([bm.verts.new((rr * math.cos(math.tau * j / n), rr * math.sin(math.tau * j / n), z - 0.012 * dessous + (0.0 if k < 2 else 0.0))) for j in range(n)] if k else [bm.verts.new((0, 0, z - 0.012 * dessous))] * n)
            for a, b in zip(rang, rang[1:]):
                for j in range(n):
                    q = list(dict.fromkeys([a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]]))
                    bm.faces.new(q if dessous else q[::-1])
            m.ajoute(bm, (lambda p: c if int((math.atan2(p.y, p.x) % math.tau) / math.tau * n) % 2 else c2) if not dessous else c2, lisse=10, ouvert=True)
        m.cyl(0.009, 0.72, FONTE, at=(0, 0, -0.80), seg=6, b=0)
        m.tube([(0, 0, -0.78), (0, 0, -0.86), (0.045, 0, -0.90), (0.085, 0, -0.85)], 0.016, BOIS, pas=6, rond=5)
        m.cyl(0.004, 2.2, FONTE, at=(0, 0, -0.10), seg=3, b=0)

    return f


OUT["parapluie_a"] = parapluie(P(0xD8483A), P(0xF0E4CC))
OUT["parapluie_b"] = parapluie(P(0x2E7EA8), P(0x7FC1D8))
OUT["parapluie_c"] = parapluie(P(0xE9A93A), P(0xD87A2E))


@piece
def montgolfiere(m):
    # 2,2 m de large, 3 m de haut, fuseaux rayés ; un feu de lampe-pile dessous.
    n = 12
    prof = [(0.26, -2.10), (0.52, -1.80), (0.86, -1.42), (1.08, -1.00), (1.10, -0.62), (0.92, -0.26), (0.56, -0.05), (0.0, 0.0)]
    couleurs = (P(0xD8483A), P(0xF0E4CC), P(0xE9A93A), P(0xF0E4CC))
    m.tour(prof, lambda p: couleurs[int((math.atan2(p.y, p.x) % math.tau) / math.tau * n) % 4], seg=n, lisse=50, ouvert=True)
    m.tour([(0.24, -2.09), (0.50, -1.80), (0.0, -1.2)][:2], P(0x8E3A30), seg=n, ouvert=True)
    m.tour([(0.27, -2.12), (0.285, -2.10), (0.275, -2.05)], FONTE, seg=n, ouvert=True)
    for i in range(4):
        a = math.tau * (i + 0.5) / 4
        m.tube([(0.26 * math.cos(a), 0.26 * math.sin(a), -2.10), (0.19 * math.cos(a), 0.19 * math.sin(a), -2.66)], 0.007, FONTE, pas=1, rond=3)
    osier = P(0xA9753F, usure=0.35)
    m.boite(0.36, 0.36, 0.26, osier, at=(0, 0, -2.90), b=0.02, pied=True)
    m.boite(0.40, 0.40, 0.05, P(0x7A5230), at=(0, 0, -2.66), b=0.012)
    for s in (1, -1):
        m.tour([(0, -0.05), (0.05, -0.03), (0.05, 0.05), (0.02, 0.08), (0, 0.08)], P(0xC8B08A), at=(0.20 * s, 0.09, -2.82), seg=6)
    m.boule(0.055, P(0xFFC060, lueur=2.4, usure=0), at=(0, 0, -2.42), ech=(1, 1, 1.5), seg=8)
    m.cyl(0.006, 0.9, FONTE, seg=3, b=0)


def oiseau(m):
    """Oiseau de papier plié, 0,5 m d'envergure, bec vers x."""
    c, o = P(0xF4F0E6, usure=0), P(0xC9D6DE, usure=0)
    m.plaque([(-0.20, 0.0), (0.0, -0.045), (0.22, 0.0), (0.0, 0.045)], 0.012, c, b=0)
    m.plaque([(-0.20, 0.0), (-0.34, 0.075), (-0.30, 0.0), (-0.34, -0.075)][::-1], 0.008, o, at=(0, 0, 0.004), b=0)
    for s in (1, -1):
        m.plaque([(-0.09, 0.0), (0.09, 0.0), (0.0, 0.30 * s)][:: s], 0.007, c if s > 0 else o, at=(0, 0, 0.010), rot=(24 * s, 0, 0), b=0)


@piece
def manege(m):
    # Deux couronnes d'oiseaux de papier qui tournent sous le crochet.
    m.cyl(0.008, 1.0, FONTE, seg=3, b=0)
    for r, z, k, d in ((1.15, -0.25, 5, 0.0), (0.62, -0.95, 4, 0.5)):
        for i in range(3):
            m.boite(2 * r, 0.018, 0.018, LAITON, at=(0, 0, z), rot=(0, 0, 60 * i + 20), b=0)
        m.tore(r, 0.012, LAITON, at=(0, 0, z), seg=18, rond=3)
        for i in range(k):
            a = math.tau * (i + d) / k
            h = 0.34 + 0.22 * ((i * 2 + 1) % 3)
            x, y = r * math.cos(a), r * math.sin(a)
            m.boite(0.005, 0.005, h, FONTE, at=(x, y, z - h), b=0, pied=True)
            with m.pose((x, y, z - h), (10, -8, math.degrees(a) + 90), ech=1.35):
                oiseau(m)
    m.cyl(0.006, 0.70, FONTE, at=(0, 0, -0.95), seg=3, b=0)


@piece
def pendule(m):
    # Grande horloge murale de 2 m : cadran de verre éclairé par sa pile, douze index.
    m.tour([(0, 0), (1.02, 0), (1.02, 0.16), (0.98, 0.20), (0.92, 0.20), (0.90, 0.13)], P(0x2C3640, usure=0.4), rot=(0, 90, 0), seg=26, ouvert=True)
    m.cyl(0.90, 0.012, P(0xF6EFD8, lueur=0.85, usure=0), at=(0.128, 0, 0), rot=(0, 90, 0), seg=26, b=0)
    for i in range(12):
        a = math.tau * i / 12
        g = i % 3 == 0
        m.boite(0.010, 0.075 if g else 0.040, 0.20 if g else 0.12, P(0x20262C, usure=0), at=(0.146, 0.77 * math.sin(a), 0.77 * math.cos(a)), rot=(-math.degrees(a), 0, 0), b=0, sans=FOND)
    m.cyl(0.075, 0.05, LAITON, at=(0.14, 0, 0), rot=(0, 90, 0), seg=10, b=0)


@piece
def aiguille_h(m):
    m.plaque([(-0.045, -0.12), (0.045, -0.12), (0.030, 0.44), (0.0, 0.50), (-0.030, 0.44)], 0.012, P(0x20262C, usure=0), at=(0.155, 0, 0), rot=(90, 0, 90), b=0)


@piece
def aiguille_m(m):
    m.plaque([(-0.030, -0.16), (0.030, -0.16), (0.018, 0.72), (0.0, 0.78), (-0.018, 0.72)], 0.012, P(0xB8382C, usure=0), at=(0.172, 0, 0), rot=(90, 0, 90), b=0)


# --- Murs -------------------------------------------------------------------------------------------------------


@piece
def cadre(m):
    # Cadre d'affiche 1,20 × 1,70 m : l'image se colle à 3 cm du mur.
    for s in (1, -1):
        m.boite(0.045, 0.05, 1.80, ACIER_SOMBRE, at=(0.022, 0.625 * s, 0), b=0, sans=FOND)
        m.boite(0.045, 1.30, 0.05, ACIER_SOMBRE, at=(0.022, 0, 0.875 * s), b=0, sans=FOND)


@piece
def departs(m):
    # Tableau des départs : caisson de 4,4 × 1,5 m, réglette, deux pattes.
    m.boite(0.24, 4.40, 1.50, P(0x1E252C, usure=0.4), at=(0.12, 0, 0), b=0.03, sans=FOND)
    m.boite(0.10, 4.50, 0.06, ACIER_SOMBRE, at=(0.26, 0, 0.76), b=0)
    m.boite(0.06, 3.9, 0.03, TUBE, at=(0.27, 0, 0.72), b=0)
    for y in (-1.6, 1.6):
        m.boite(0.05, 0.10, 0.5, ACIER_SOMBRE, at=(0.03, y, 0.95), b=0, sans=FOND)


@piece
def guichet(m):
    # Guichet fermé : encadrement, rideau à lames aux deux tiers, tablette et passe-monnaie, lampe verte. Bas de la tablette à 1 m.
    m.boite(0.06, 1.44, 1.32, P(0x2C3640, usure=0.3), at=(0.03, 0, 1.70), b=0, sans=FOND)
    m.boite(0.02, 1.24, 1.10, P(0x141B21, usure=0), at=(0.065, 0, 1.70), b=0, sans=FOND)
    for i in range(8):
        m.boite(0.03, 1.24, 0.075, P(0x7A8288, usure=0.3), at=(0.075, 0, 2.21 - i * 0.092), rot=(0, 14, 0), b=0, sans=FOND)
    m.boite(0.24, 1.50, 0.05, BOIS, at=(0.12, 0, 1.02), b=0.012)
    m.boite(0.12, 0.34, 0.012, ACIER, at=(0.13, 0, 1.048), b=0)
    m.boite(0.05, 0.60, 0.17, BLEU, at=(0.05, 0, 2.47), b=0.008, sans=FOND)
    m.boite(0.03, 0.40, 0.05, P(0xF2F8FC, lueur=0.5, usure=0), at=(0.07, 0, 2.47), b=0, sans=FOND)
    # Sonnette, tampon, crayon au bout de sa chaînette.
    m.boule(0.035, LAITON, at=(0.15, 0.42, 1.045), seg=8, coupe=(0, 1))
    m.boite(0.03, 0.05, 0.03, FONTE, at=(0.12, -0.36, 1.045), b=0, pied=True)
    m.cyl(0.010, 0.06, ORANGE, at=(0.12, -0.36, 1.07), seg=6, b=0)
    m.tube([(0.08, 0.56, 1.05), (0.13, 0.50, 0.98), (0.16, 0.46, 1.05)], 0.004, FONTE, pas=4, rond=3)


@piece
def camera(m):
    m.boite(0.03, 0.10, 0.14, BLANC, at=(0.015, 0, 0), b=0, sans=FOND)
    m.tube([(0.02, 0, 0), (0.12, 0, 0.0), (0.16, 0, -0.06)], 0.014, ACIER_SOMBRE, pas=3, rond=5)
    with m.pose((0.20, 0, -0.10), (0, 24, 0)):
        m.boite(0.24, 0.09, 0.085, BLANC, b=0.012)
        m.boite(0.29, 0.11, 0.016, BLANC, at=(0.02, 0, 0.052), b=0)
        m.cyl(0.032, 0.03, PLASTIQUE_NOIR, at=(0.115, 0, 0), rot=(0, 90, 0), seg=8, b=0)
        m.boite(0.008, 0.014, 0.014, P(0xE0483E, lueur=2.4, usure=0), at=(0.122, 0.034, -0.030), b=0)


@piece
def haut_parleur(m):
    m.boite(0.05, 0.12, 0.10, ACIER_SOMBRE, at=(0.025, 0, 0), b=0, sans=FOND)
    m.tour([(0.045, 0.0), (0.050, 0.10), (0.085, 0.18), (0.15, 0.25), (0.135, 0.245), (0.05, 0.14), (0, 0.12)], P(0xD9D2C0, usure=0.3), at=(0.05, 0, 0.0), rot=(0, 112, 0), seg=12, ouvert=True)


@piece
def aeration(m):
    # Grille d'air, 0,9 × 0,5 m, poussière en éventail au-dessus.
    m.boite(0.03, 0.90, 0.50, ACIER_SOMBRE, at=(0.015, 0, 0), b=0, sans=FOND)
    m.boite(0.01, 0.80, 0.40, P(0x14191E, usure=0), at=(0.028, 0, 0), b=0, sans=FOND)
    for i in range(7):
        m.boite(0.030, 0.80, 0.012, ACIER, at=(0.040, 0, -0.165 + i * 0.055), rot=(0, 32, 0), b=0)


@piece
def interphone(m):
    # Borne d'appel d'urgence : jaune, gros bouton, grille, combiné absent.
    m.boite(0.09, 0.34, 0.62, JAUNE, at=(0.045, 0, 0), b=0.02, sans=FOND)
    m.boite(0.012, 0.26, 0.20, PLASTIQUE_NOIR, at=(0.092, 0, 0.16), b=0, sans=FOND)
    for i in range(4):
        m.boite(0.006, 0.20, 0.012, ACIER, at=(0.100, 0, 0.10 + i * 0.040), b=0, sans=FOND)
    m.cyl(0.055, 0.02, FONTE, at=(0.088, 0, -0.09), rot=(0, 90, 0), seg=12, b=0)
    m.cyl(0.040, 0.03, P(0xE0483E, lueur=1.2, usure=0), at=(0.098, 0, -0.09), rot=(0, 90, 0), seg=12, b=0.006)
    m.boite(0.008, 0.24, 0.07, BLANC, at=(0.092, 0, -0.22), b=0, sans=FOND)


@piece
def lance(m):
    # Robinet d'incendie : roue rouge, tuyau enroulé, lance.
    m.boite(0.05, 0.74, 0.74, P(0xB8332A, usure=0.3), at=(0.025, 0, 0), b=0.012, sans=FOND)
    for r in (0.295, 0.235):
        m.tore(r, 0.027, P(0xE3D6BC, usure=0), at=(0.11, 0, 0), rot=(0, 90, 0), seg=16, rond=4)
    m.cyl(0.33, 0.02, P(0x9C2A22), at=(0.055, 0, 0), rot=(0, 90, 0), seg=16, b=0)
    m.cyl(0.10, 0.12, ACIER, at=(0.06, 0, 0), rot=(0, 90, 0), seg=10, b=0)
    m.tube([(0.12, -0.30, 0.0), (0.12, -0.33, -0.20), (0.10, -0.26, -0.44)], 0.024, P(0xE3D6BC, usure=0), pas=5, rond=5)
    m.tour([(0, 0), (0.030, 0), (0.030, 0.10), (0.016, 0.24), (0, 0.24)], LAITON, at=(0.10, -0.26, -0.42), rot=(180, 0, 0), seg=8)


@piece
def secours(m):
    m.boite(0.14, 0.42, 0.34, BLANC, at=(0.07, 0, 0), b=0.02, sans=FOND)
    for a, b in ((0.18, 0.055), (0.055, 0.18)):
        m.boite(0.008, a, b, P(0x2F9A5B, lueur=0.35, usure=0), at=(0.143, 0, 0), b=0, sans=FOND)
    m.boite(0.03, 0.05, 0.03, ACIER, at=(0.15, -0.16, 0), b=0)


@piece
def boitier(m):
    # Boîte de dérivation et son fourreau qui monte.
    m.boite(0.08, 0.22, 0.28, VERT, at=(0.04, 0, 0), b=0.010, sans=FOND)
    m.cyl(0.022, 1.7, ACIER_SOMBRE, at=(0.035, 0.05, 0.13), seg=6, b=0)
    m.cyl(0.016, 1.7, ACIER_SOMBRE, at=(0.030, -0.04, 0.13), seg=6, b=0)
    for z in (0.7, 1.4):
        m.boite(0.05, 0.18, 0.03, ACIER, at=(0.030, 0.005, z), b=0, sans=FOND)
    m.boite(0.006, 0.09, 0.06, JAUNE, at=(0.083, 0, 0.05), b=0, sans=FOND)


@piece
def gaine(m):
    # Chemin de câbles : 4 m, échelle d'acier, faisceau, un câble qui s'échappe.
    for z in (0.0, 0.16):
        m.boite(0.03, 4.0, 0.025, ACIER_SOMBRE, at=(0.10, 0, z), b=0)
    for i in range(9):
        m.boite(0.03, 0.025, 0.16, ACIER_SOMBRE, at=(0.085, -1.9 + i * 0.475, 0.08), b=0)
    for k, (z, c) in enumerate(((0.035, 0x2A2F33), (0.075, 0xA8432E), (0.115, 0x2A2F33), (0.140, 0x2E5875))):
        m.tour([(0.018, -2.0), (0.018, 2.0)], P(c, usure=0), at=(0.125, 0, z), rot=(90, 0, 0), seg=5, lisse=80, ouvert=True)
    for y in (-1.5, 1.5):
        m.boite(0.10, 0.05, 0.20, ACIER_SOMBRE, at=(0.05, y, 0.08), b=0, sans=FOND)
    m.tube([(0.125, 0.6, 0.03), (0.15, 0.75, -0.20), (0.13, 1.05, -0.26), (0.125, 1.3, 0.03)], 0.014, P(0x2A2F33, usure=0), pas=8, rond=4)


@piece
def descente(m):
    # Tuyau d'eau de pluie, 3,5 m, colliers, regard au pied, trace de rouille.
    m.cyl(0.055, 3.4, P(0x6C7378, usure=0.2), at=(0.09, 0, 0.10), seg=8, b=0)
    for z in (0.7, 1.9, 3.1):
        m.boite(0.10, 0.16, 0.04, ACIER_SOMBRE, at=(0.06, 0, z), b=0, sans=FOND)
    m.tour([(0.06, 0), (0.075, 0.02), (0.075, 0.10), (0.055, 0.12)], P(0x8A5A3A), at=(0.09, 0, 1.3), seg=8, ouvert=True)
    m.boite(0.24, 0.24, 0.03, FONTE, at=(0.12, 0, 0), b=0, pied=True)
    m.boite(0.10, 0.12, 0.16, P(0x6C7378), at=(0.11, 0, 0.03), b=0.02, pied=True)


@piece
def prise(m):
    m.boite(0.02, 0.11, 0.11, BLANC, at=(0.01, 0, 0), b=0.004, sans=FOND)
    m.cyl(0.036, 0.006, P(0xC9C2B4, usure=0), at=(0.018, 0, 0), rot=(0, 90, 0), seg=10, b=0)
    for s in (1, -1):
        m.boite(0.004, 0.010, 0.010, FONTE, at=(0.025, 0.016 * s, 0), b=0, sans=FOND)


@piece
def plaque_quai(m):
    # Panneau du nom de quai : émail bleu, liseré blanc.
    m.boite(0.03, 2.40, 0.56, BLANC, at=(0.015, 0, 0), b=0.008, sans=FOND)
    m.boite(0.03, 2.30, 0.46, P(0x1D4E86, brille=0.6, usure=0), at=(0.020, 0, 0), b=0, sans=FOND)


@piece
def secoursbloc(m):
    # Bloc de secours : le seul qui reste quand le courant tombe.
    m.boite(0.08, 0.40, 0.16, BLANC, at=(0.04, 0, 0), b=0.010, sans=FOND)
    m.boite(0.012, 0.34, 0.10, P(0x9FE8B8, lueur=1.4, usure=0), at=(0.082, 0, 0), b=0, sans=FOND)


# --- Vestiaire, atelier, soufflerie, poste de contrôle ---------------------------------------------------------------


def veste(m, y, c, bande, l=0.40):
    with m.pose((0.10, y, 0)):
        m.plaque([(-0.07, 0.0), (0.07, 0.0), (0.21, -0.10), (0.23, -0.58), (0.15, -0.60), (0.14, -0.30), (0.17, -0.74), (-0.17, -0.74), (-0.14, -0.30), (-0.15, -0.60), (-0.23, -0.58), (-0.21, -0.10)][::-1], 0.09, c, at=(-0.045, 0, 0), rot=(90, 0, 90), b=0.02)
        m.boite(0.10, 0.36, 0.035, bande, at=(0.0, 0, -0.42), b=0)
        m.boite(0.012, 0.012, 0.52, bande, at=(0.048, 0, -0.44), b=0)


@piece
def pateres(m):
    # Vestiaire : barre de bois, trois vestes de service, une casquette, une écharpe.
    m.boite(0.04, 2.30, 0.11, BOIS, at=(0.02, 0, 0.0), b=0.008, sans=FOND)
    for i in range(6):
        y = -0.95 + i * 0.38
        m.tube([(0.03, y, 0.0), (0.10, y, -0.01), (0.115, y, 0.045)], 0.010, LAITON, pas=3, rond=4)
    veste(m, -0.95, P(0xD4622A, usure=0.05), P(0xF2E9C8, usure=0))
    veste(m, -0.19, P(0x35506E, usure=0.05), P(0xB4BCC2, usure=0))
    veste(m, 0.57, P(0xD4622A, usure=0.05), P(0xF2E9C8, usure=0))
    m.boule(0.13, P(0x35506E), at=(0.13, 0.95, -0.02), ech=(0.8, 1, 0.75), seg=10, coupe=(-0.1, 1))
    m.plaque([(x, y) for x, y in superellipse(0.07, 0.10, 2.4, 10)], 0.012, FONTE, at=(0.23, 0.95, -0.045), rot=(0, 16, 0), b=0)
    m.tube([(0.10, 0.17, 0.0), (0.11, 0.21, -0.35), (0.10, 0.22, -0.72)], 0.040, P(0xB8332A), pas=5, rond=5, plat=0.35)
    m.tube([(0.10, 0.17, 0.0), (0.12, 0.12, -0.25), (0.11, 0.11, -0.50)], 0.040, P(0x9C2A22), pas=5, rond=5, plat=0.35)


@piece
def etagere(m):
    # Tablette murale : thermos, tasses, radio, casque de chantier, boîte à biscuits.
    m.boite(0.26, 1.70, 0.035, BOIS, at=(0.13, 0, 0), b=0.006)
    for y in (-0.65, 0.65):
        m.boite(0.20, 0.03, 0.03, FONTE, at=(0.11, y, -0.06), rot=(0, 32, 0), b=0)
    z = 0.018
    m.tour([(0, 0), (0.045, 0), (0.045, 0.20), (0.030, 0.23), (0.032, 0.27), (0, 0.28)], P(0x2F7A6A, usure=0.3), at=(0.12, -0.70, z), seg=10)
    for y, c in ((-0.52, 0xECE8DE), (-0.40, 0xD4622A), (-0.29, 0x2563A8)):
        m.tour([(0, 0), (0.034, 0), (0.038, 0.085), (0.030, 0.085), (0.028, 0.02), (0, 0.02)], P(c), at=(0.13, y, z), seg=10)
        m.tore(0.024, 0.007, P(c), at=(0.13, y + 0.045, z + 0.045), rot=(0, 90, 0), seg=8, rond=3)
    m.boite(0.12, 0.34, 0.20, P(0x6B3D2A, usure=0.35), at=(0.13, 0.02, z), b=0.016, pied=True)
    m.cyl(0.065, 0.012, PLASTIQUE_NOIR, at=(0.188, -0.06, z + 0.10), rot=(0, 90, 0), seg=12, b=0)
    m.boite(0.010, 0.11, 0.045, P(0xFFD08A, lueur=0.9, usure=0), at=(0.192, 0.09, z + 0.13), b=0, sans=FOND)
    m.cyl(0.004, 0.34, ACIER, at=(0.09, 0.15, z + 0.18), rot=(-28, 0, 0), seg=3, b=0)
    m.boule(0.125, JAUNE, at=(0.13, 0.42, z), ech=(1.05, 0.95, 0.95), seg=10, coupe=(0, 1))
    m.tour([(0.12, 0), (0.155, 0.004), (0.12, 0.014)], JAUNE, at=(0.135, 0.42, z), seg=12)
    m.cyl(0.085, 0.14, P(0xA83A32, usure=0.3), at=(0.13, 0.70, z), seg=12, b=0.008)
    m.cyl(0.088, 0.018, LAITON, at=(0.13, 0.70, z + 0.135), seg=12, b=0)


@piece
def outils(m):
    # Panneau d'atelier : chaque outil a son contour peint ; il en manque un.
    m.boite(0.03, 2.40, 1.20, P(0x4C6B62, usure=0.2), at=(0.015, 0, 0), b=0, sans=FOND)
    X = 0.045
    clair = P(0xD7DDD4, usure=0)
    manche, fer = P(0xB07C4A), ACIER
    # Marteau, scie, clé, tournevis, pinces, niveau, rouleaux.
    m.boite(0.03, 0.035, 0.40, manche, at=(X, -1.02, 0.10), b=0.006)
    m.boite(0.04, 0.17, 0.055, FONTE, at=(X, -1.02, 0.31), b=0.008)
    m.plaque([(-0.80, 0.42), (-0.22, 0.42), (-0.22, 0.36), (-0.80, 0.24)][::-1], 0.008, fer, at=(X - 0.01, 0, 0), rot=(90, 0, 90), b=0)
    m.plaque([(-0.86, 0.20), (-0.74, 0.22), (-0.74, 0.44), (-0.88, 0.46)], 0.03, manche, at=(X - 0.015, 0, 0), rot=(90, 0, 90), b=0.006)
    for i, l in enumerate((0.34, 0.29, 0.24, 0.20)):
        y = -0.62 + i * 0.11
        m.boite(0.014, 0.026, l, fer, at=(X, y, -0.02), b=0, pied=False)
        m.tore(0.026, 0.009, fer, at=(X, y, l / 2 - 0.005), rot=(0, 90, 0), seg=8, rond=3)
    for i, c in enumerate((0xD8483A, 0xE9B33A, 0x2563A8, 0xD4622A)):
        y = 0.02 + i * 0.09
        m.cyl(0.018, 0.11, P(c), at=(X, y, 0.26), seg=6, b=0)
        m.cyl(0.005, 0.15, fer, at=(X, y, 0.11), seg=4, b=0)
    # Le contour vide : la clé à molette n'est pas revenue.
    m.boite(0.004, 0.075, 0.42, clair, at=(0.031, 0.55, 0.16), rot=(18, 0, 0), b=0, sans=FOND)
    m.cyl(0.075, 0.004, clair, at=(0.030, 0.48, 0.38), rot=(0, 90, 0), seg=10, b=0)
    for y, r, c in ((0.82, 0.13, 0xD4622A), (1.05, 0.10, 0x2A2F33)):
        m.tore(r, 0.030, P(c, usure=0), at=(X + 0.01, y, 0.28), rot=(0, 90, 0), seg=12, rond=4)
    m.boite(0.04, 0.62, 0.07, JAUNE, at=(X, 0.80, -0.06), b=0.006)
    m.boite(0.044, 0.07, 0.04, P(0x9BE07A, lueur=0.6, usure=0), at=(X, 0.80, -0.055), b=0)
    # Tablette basse : bocaux de vis, chiffon, lampe baladeuse.
    m.boite(0.20, 2.40, 0.03, BOIS, at=(0.10, 0, -0.50), b=0)
    for i in range(7):
        y = -1.05 + i * 0.17
        m.cyl(0.050, 0.11, P((0xB9A98A, 0x8A949B, 0xC79A4B)[i % 3], usure=0), at=(0.11, y, -0.485), seg=6, b=0)
        m.cyl(0.052, 0.022, P((0xB8332A, 0x2563A8)[i % 2]), at=(0.11, y, -0.375), seg=6, b=0)
    m.boite(0.14, 0.26, 0.03, P(0xB8332A, usure=0), at=(0.12, 0.42, -0.470), rot=(4, 0, 14), b=0.010)
    m.cyl(0.05, 0.16, JAUNE, at=(0.11, 0.75, -0.43), rot=(90, 0, 0), seg=8, b=0.01)


@piece
def soufflerie(m):
    # Grand ventilateur d'extraction, 2,3 m : cadre, carénage, moyeu. Les pales tournent à part.
    n = 20
    for s in (1, -1):
        arc = [(s * 1.02 * math.sin(math.pi * i / n), -1.02 * math.cos(math.pi * i / n)) for i in range(n + 1)]
        c = [(0, -1.18), (s * 1.18, -1.18), (s * 1.18, 1.18), (0, 1.18)] + arc[::-1]
        m.plaque(c[::s], 0.10, VERT, rot=(90, 0, 90), b=0)
    m.tour([(1.02, 0.02), (1.02, 0.20), (1.09, 0.20), (1.09, 0.10)], JAUNE, rot=(0, 90, 0), seg=28, ouvert=True)
    m.cyl(1.03, 0.012, P(0x10151A, usure=0), at=(0.004, 0, 0), rot=(0, 90, 0), seg=28, b=0)
    for a in (0, 90):
        m.boite(0.03, 2.08, 0.05, ACIER_SOMBRE, at=(0.225, 0, 0), rot=(a + 45, 0, 0), b=0)
    for r in (0.45, 0.78):
        m.tore(r, 0.010, ACIER_SOMBRE, at=(0.235, 0, 0), rot=(0, 90, 0), seg=18, rond=3)
    m.cyl(0.16, 0.05, JAUNE, at=(0.22, 0, 0), rot=(0, 90, 0), seg=14, b=0.01)
    for y in (1.09, -1.09):
        for z in (1.09, -1.09):
            m.cyl(0.035, 0.02, ACIER, at=(0.098, y, z), rot=(0, 90, 0), seg=6, b=0)


@piece
def pales(m):
    m.cyl(0.18, 0.12, ACIER_SOMBRE, at=(0.04, 0, 0), rot=(0, 90, 0), seg=12, b=0.01)
    for i in range(6):
        with m.pose((0.10, 0, 0), (60 * i, 0, 0)):
            m.plaque([(-0.10, 0.14), (0.10, 0.14), (0.24, 0.90), (0.02, 0.98), (-0.13, 0.90)], 0.012, P(0x8A949B, usure=0.2), rot=(90, 0, 62), b=0)


@piece
def manometres(m):
    # Colonne de tuyaux, quatre cadrans, une vanne rouge.
    for y in (-0.42, 0.0, 0.42):
        m.cyl(0.05, 2.6, P(0x7F96A0 if y else 0xB9C3C8, usure=0.2), at=(0.09, y, -1.3), seg=6, b=0)
        for z in (-0.8, 0.75):
            m.tour([(0.052, 0), (0.075, 0.01), (0.075, 0.06), (0.052, 0.07)], ACIER_SOMBRE, at=(0.09, y, z), seg=6, ouvert=True)
    m.tour([(0.045, -0.42), (0.045, 0.42)], P(0xB9C3C8), at=(0.09, 0, -0.30), rot=(90, 0, 0), seg=8, lisse=80, ouvert=True)
    for i, (y, z, a) in enumerate(((-0.42, 0.28, -50), (0.0, 0.28, 20), (0.42, 0.28, 65), (0.0, -0.02, -15))):
        m.cyl(0.135, 0.05, LAITON, at=(0.13, y, z), rot=(0, 90, 0), seg=14, b=0)
        m.cyl(0.112, 0.006, P(0xF4F0E4, lueur=0.25, usure=0), at=(0.180, y, z), rot=(0, 90, 0), seg=14, b=0)
        m.boite(0.004, 0.012, 0.085, P(0xB8332A, usure=0), at=(0.190, y + 0.03 * math.sin(R(-a)), z + 0.03 * math.cos(R(a))), rot=(a, 0, 0), b=0)
    m.tore(0.15, 0.018, P(0xB8332A, usure=0.2), at=(0.22, 0.42, -0.30), rot=(0, 90, 0), seg=14, rond=5)
    for a in (0, 60, 120):
        m.boite(0.016, 0.30, 0.016, P(0xB8332A), at=(0.22, 0.42, -0.30), rot=(a, 0, 0), b=0)
    m.cyl(0.02, 0.10, ACIER, at=(0.13, 0.42, -0.30), rot=(0, 90, 0), seg=6, b=0)


@piece
def pupitre(m):
    # Poste de contrôle : rangée de six écrans inclinés sur consoles, réglette de boutons. Les images sont collées à part.
    m.boite(0.05, 3.70, 1.32, P(0x2C3640, usure=0.3), at=(0.025, 0, 0), b=0, sans=FOND)
    for r in range(2):
        for c in range(3):
            m.boite(0.11, 1.14, 0.60, PLASTIQUE_NOIR, at=(0.10, (c - 1) * 1.21, 0.325 - r * 0.65), b=0.014, sans=FOND)
    m.boite(0.24, 3.70, 0.05, GRIS, at=(0.12, 0, -0.72), rot=(0, 12, 0), b=0.008)
    for i in range(22):
        y = -1.72 + i * 0.164
        c = (0xE0483E, 0x3CC96E, 0xE9B33A, 0xECE8DE, 0x2563A8)[(i * 7) % 5]
        on = i % 4 == 0
        m.boite(0.030, 0.045, 0.024, P(c, lueur=1.2, usure=0) if on else P(c, usure=0), at=(0.10 + 0.06 * (i % 2), y, -0.695 - 0.013 * (i % 2)), b=0, pied=True)


@piece
def cles(m):
    # Tableau des clés : seize crochets, dont trois vides.
    m.boite(0.05, 0.90, 0.64, BOIS, at=(0.025, 0, 0), b=0.012, sans=FOND)
    m.boite(0.02, 0.82, 0.56, P(0x35506E, usure=0), at=(0.048, 0, 0), b=0, sans=FOND)
    for i in range(16):
        y, z = -0.32 + (i % 8) * 0.092, 0.17 - (i // 8) * 0.26
        m.boite(0.03, 0.010, 0.010, LAITON, at=(0.07, y, z), b=0)
        if i not in (3, 9, 14):
            c = P((0xE9B33A, 0xD8483A, 0x7FC1D8)[i % 3], usure=0)
            m.boite(0.008, 0.042, 0.050, c, at=(0.074, y, z - 0.045), b=0)
            m.boite(0.006, 0.014, 0.062, ACIER, at=(0.074, y, z - 0.098), b=0)


@piece
def velo(m):
    # Vélo pendu au mur par sa roue avant, crochet compris : 1,65 m de haut, 0,24 de profondeur.
    cadre, pneu = P(0x2F8A7A, usure=0.3, brille=0.4), P(0x24272B, usure=0)
    m.boite(0.04, 0.10, 0.10, ACIER_SOMBRE, at=(0.02, 0, 0.36), b=0, sans=FOND)
    m.tube([(0.03, 0, 0.36), (0.13, 0, 0.36), (0.15, 0, 0.31)], 0.012, ACIER, pas=3, rond=4)
    with m.pose((0.14, 0, 0.0), (90, 0, 90)):
        # Dans ce repère : x vers la gauche du mur, y vers le haut.
        for y in (0.0, -1.02):
            m.tore(0.32, 0.020, pneu, at=(0, y, 0), seg=18, rond=3)
            m.cyl(0.030, 0.05, ACIER, at=(0, y, -0.025), seg=6, b=0)
            for k in range(4):
                m.boite(0.60, 0.004, 0.004, ACIER, at=(0, y, 0), rot=(0, 0, 45 * k + 10), b=0)
        # Fourche, tube diagonal, tube supérieur, tube de selle, bases.
        for a, b, r in (((0, 0), (0.22, -0.30), 0.013), ((0.22, -0.30), (0.02, -0.62), 0.018), ((0.24, -0.33), (0.30, -0.76), 0.016), ((0.02, -0.62), (0.34, -0.80), 0.015), ((0.02, -0.62), (0, -1.02), 0.011), ((0.30, -0.76), (0, -1.02), 0.010)):
            m.tube([(*a, 0), (*b, 0)], r, cadre, pas=1, rond=5)
        m.boite(0.05, 0.24, 0.07, P(0x5A3324), at=(0.40, -0.86, 0), rot=(0, 0, 8), b=0.015)
        m.tube([(0.22, -0.30, 0), (0.31, -0.25, 0), (0.33, -0.24, 0.10), (0.27, -0.20, 0.10)], 0.012, ACIER, pas=5, rond=4)
        m.cyl(0.075, 0.012, ACIER, at=(0.02, -0.62, 0.02), seg=12, b=0)


@piece
def linge(m):
    # Corde à linge entre deux tuyaux, 3 m : gilets, chaussettes, un drapeau de manœuvre. Suspendue, elle balance.
    f = lambda y: -0.16 * (1 - (y / 1.5) ** 2)
    m.tube([(0, y, f(y)) for y in (-1.5, -0.75, 0, 0.75, 1.5)], 0.006, CREME, pas=8, rond=3)
    for y, l, h, c in ((-1.05, 0.34, 0.46, 0xD4622A), (-0.42, 0.30, 0.42, 0x35506E), (0.62, 0.36, 0.44, 0xD4622A)):
        m.plaque([(y - l / 2, 0), (y + l / 2, 0), (y + l * 0.45, -h), (y - l * 0.45, -h)][::-1], 0.018, P(c, usure=0), at=(-0.009, 0, f(y)), rot=(90, 0, 90), b=0)
        m.boite(0.022, l * 0.9, 0.05, P(0xF2E9C8, usure=0), at=(0, y, f(y) - h * 0.62), b=0)
    for y in (0.02, 0.14):
        m.plaque([(y - 0.03, 0), (y + 0.03, 0), (y + 0.03, -0.20), (y + 0.09, -0.25), (y + 0.05, -0.29), (y - 0.03, -0.24)][::-1], 0.016, P(0xECE8DE, usure=0), at=(-0.008, 0, f(y)), rot=(90, 0, 90), b=0)
    m.boite(0.012, 0.24, 0.20, P(0xB8332A, usure=0), at=(0, 1.08, f(1.08) - 0.10), b=0)


# --- Kiosques, passerelle, voûte --------------------------------------------------------------------------------------


@piece
def presse(m):
    # Sur le comptoir du kiosque à journaux : piles ficelées, tourniquet de cartes, caisse.
    for x, y, n, c in ((0, -1.15, 5, 0xE8E2D2), (0.03, -0.72, 3, 0xD9DEE0), (0, 0.30, 6, 0xE8E2D2)):
        for k in range(n):
            m.boite(0.26, 0.36, 0.022, P(c, usure=0), at=(x, y, 0.024 * k), rot=(0, 0, (k * 37) % 7 - 3), b=0, pied=True)
        m.boite(0.10, 0.20, 0.004, P(0x59666F, usure=0), at=(x + 0.04, y, 0.024 * n), b=0, pied=True)
        m.boite(0.27, 0.012, 0.024 * n + 0.004, P(0xB8332A, usure=0), at=(x, y + 0.10, 0), b=0, pied=True)
    m.cyl(0.10, 0.02, FONTE, at=(0, 0.86, 0), seg=10, b=0)
    m.cyl(0.012, 0.42, ACIER, at=(0, 0.86, 0), seg=5, b=0)
    for k in range(3):
        for a in range(4):
            c = (0x7FC1D8, 0xE9B33A, 0xD8483A, 0x5FA37A, 0xECE8DE)[(k * 3 + a * 2) % 5]
            t = math.tau * a / 4 + k * 0.4
            m.boite(0.006, 0.10, 0.075, P(c, usure=0), at=(0.065 * math.cos(t), 0.86 + 0.065 * math.sin(t), 0.10 + k * 0.12), rot=(0, 0, math.degrees(t)), b=0)


@piece
def cafe(m):
    # Sur le comptoir du café : machine à deux groupes, pile de tasses, cloche à gâteaux, menu.
    m.boite(0.30, 0.62, 0.34, ACIER, at=(-0.02, -0.75, 0.04), b=0.02, pied=True)
    m.boite(0.34, 0.66, 0.05, P(0xB8332A, usure=0.3), at=(-0.02, -0.75, 0.38), b=0.012, pied=True)
    m.boite(0.10, 0.50, 0.03, PLASTIQUE_NOIR, at=(0.15, -0.75, 0.05), b=0, pied=True)
    for y in (-0.90, -0.62):
        m.cyl(0.035, 0.05, PLASTIQUE_NOIR, at=(0.16, y, 0.20), seg=8, b=0)
        m.boite(0.14, 0.024, 0.022, PLASTIQUE_NOIR, at=(0.23, y, 0.215), b=0)
        m.tour([(0, 0), (0.026, 0), (0.034, 0.055), (0.027, 0.055), (0, 0.012)], BLANC, at=(0.16, y, 0.08), seg=8)
    m.boite(0.008, 0.10, 0.03, P(0x3CC96E, lueur=1.4, usure=0), at=(0.135, -0.75, 0.32), b=0)
    for i in range(6):
        m.tour([(0, 0), (0.030, 0), (0.038, 0.045), (0.030, 0.045), (0, 0.010)], BLANC, at=(-0.08 + 0.09 * (i % 3), -0.80 + 0.10 * (i // 3), 0.43), seg=8)
    m.cyl(0.15, 0.02, BOIS, at=(0, 0.05, 0), seg=14, b=0)
    for i in range(5):
        a = math.tau * i / 5
        m.boule(0.045, P((0xC98A4A, 0x7A4A2C)[i % 2], usure=0), at=(0.075 * math.cos(a), 0.05 + 0.075 * math.sin(a), 0.03), ech=(1, 1, 0.8), seg=6, coupe=(-0.2, 1))
    m.tore(0.145, 0.006, P(0xBFD8E2, brille=1, usure=0), at=(0, 0.05, 0.03), seg=14, rond=3)
    for a in (0, 90):
        m.tore(0.145, 0.004, P(0xBFD8E2, brille=1, usure=0), at=(0, 0.05, 0.03), rot=(90, 0, a), arc=(0, 180), seg=16, rond=3)
    m.boule(0.018, LAITON, at=(0, 0.05, 0.185), seg=6)
    m.boite(0.02, 0.26, 0.34, P(0x24302C, usure=0), at=(0.05, 0.72, 0.0), rot=(0, -12, 0), b=0, pied=True)
    m.boite(0.024, 0.30, 0.02, BOIS, at=(0.05, 0.72, 0.0), b=0, pied=True)
    for z, l in ((0.26, 0.16), (0.20, 0.19), (0.14, 0.12)):
        m.boite(0.004, l, 0.012, BLANC, at=(0.062 - z * 0.2, 0.72, z), rot=(0, -12, 0), b=0)


@piece
def pause(m):
    # Posée sur un caisson : partie de cartes en plan, deux tasses, une gamelle ouverte, un thermos.
    for i in range(9):
        a, r = i * 2.4, 0.10 + 0.05 * (i % 4)
        m.boite(0.088, 0.060, 0.003, P(0xF4F0E4 if i % 3 else 0xB8332A, usure=0), at=(r * math.cos(a) - 0.05, r * 1.6 * math.sin(a), 0.002 + 0.0012 * i), rot=(0, 0, i * 47), b=0)
    m.boite(0.088, 0.060, 0.030, P(0xB8332A, usure=0), at=(0.20, 0.02, 0), rot=(0, 0, 12), b=0, pied=True)
    for x, y, c in ((-0.26, 0.40, 0x2563A8), (0.14, -0.44, 0xECE8DE)):
        m.tour([(0, 0), (0.036, 0), (0.040, 0.090), (0.032, 0.090), (0.030, 0.06), (0, 0.06)], P(c), at=(x, y, 0), seg=10)
        m.tore(0.026, 0.007, P(c), at=(x, y + 0.048, 0.048), rot=(0, 90, 0), seg=8, rond=3)
    m.boite(0.17, 0.26, 0.075, ACIER, at=(-0.16, -0.62, 0), rot=(0, 0, -18), b=0.014, pied=True)
    m.boite(0.14, 0.11, 0.05, P(0xD8A860, usure=0), at=(-0.15, -0.68, 0.045), rot=(0, 0, -18), b=0.012, pied=True)
    m.tour([(0, 0), (0.048, 0), (0.048, 0.21), (0.032, 0.24), (0.034, 0.29), (0, 0.30)], P(0xB8332A, usure=0.3), at=(-0.22, 0.72, 0), seg=10)


@piece
def chantier(m):
    # Posée sur un caisson : boîte à outils ouverte, rouleau de câble, gants, lampe torche éteinte.
    rouge = P(0xB8332A, usure=0.35)
    m.boite(0.24, 0.50, 0.17, rouge, at=(0, -0.42, 0), b=0.012, pied=True)
    m.boite(0.20, 0.46, 0.02, P(0x20262C, usure=0), at=(0, -0.42, 0.162), b=0)
    m.boite(0.03, 0.50, 0.17, rouge, at=(-0.16, -0.42, 0.22), rot=(0, -18, 0), b=0.006)
    for y, c, a in ((-0.56, ACIER, 8), (-0.44, P(0xE9B33A), -12), (-0.32, P(0x2563A8), 5)):
        m.boite(0.03, 0.03, 0.17, c, at=(0.02, y, 0.20), rot=(a, 14, 0), b=0.004)
    for z in (0.028, 0.080):
        m.tore(0.17, 0.028, P(0xD4622A if z < 0.05 else 0x2A2F33, usure=0), at=(0.02, 0.22, z), seg=16, rond=5)
    m.tube([(0.18, 0.24, 0.03), (0.24, 0.42, 0.02), (0.14, 0.58, 0.015)], 0.016, P(0xD4622A, usure=0), pas=5, rond=4)
    for x, y, a in ((0.06, 0.72, 20), (-0.06, 0.80, -35)):
        m.boite(0.11, 0.18, 0.035, P(0xC99A5A, usure=0), at=(x, y, 0.018), rot=(0, 0, a), b=0.012)


@piece
def cadenas(m):
    # Cadenas accrochés au garde-corps : une grappe d'un mètre.
    for i in range(9):
        y = -0.46 + i * 0.115 + 0.02 * ((i * 5) % 3)
        c = P((0xC79A4B, 0xB8332A, 0x7F8A92, 0x2F8A7A, 0xE9B33A)[(i * 3) % 5], usure=0.2)
        t = 0.8 + 0.12 * ((i * 7) % 4)
        with m.pose((0.012 * (1 if i % 2 else -1), y, -0.012), (0, 0, 20 * ((i * 5) % 5 - 2)), ech=t):
            m.boite(0.022, 0.056, 0.048, c, at=(0, 0, -0.068), b=0)
            m.tore(0.019, 0.005, ACIER, at=(0, 0, -0.042), rot=(0, 90, 0), arc=(0, 180), seg=8, rond=3)


# --- Vie ------------------------------------------------------------------------------------------------------------------


@piece
def pigeon(m):
    # Corps ; les ailes battent à part. Bec vers x, pattes sur l'origine.
    g, c, v = P(0x7E8894, usure=0), P(0x5F6A76, usure=0), P(0x4F8A78, usure=0)
    m.boule(0.075, g, at=(0, 0, 0.105), rot=(0, -18, 0), ech=(1.5, 0.95, 0.95), seg=10)
    m.boule(0.042, c, at=(0.095, 0, 0.185), seg=8)
    m.tour([(0.050, 0), (0.036, 0.075)], v, at=(0.070, 0, 0.125), rot=(0, 18, 0), seg=8, ouvert=True)
    m.tour([(0.010, 0), (0, 0.030)], P(0x33383E, usure=0), at=(0.130, 0, 0.183), rot=(0, 96, 0), seg=4, ouvert=True)
    m.plaque([(-0.09, 0.030), (-0.20, 0.045), (-0.20, -0.045), (-0.09, -0.030)], 0.012, c, at=(0, 0, 0.085), rot=(0, -6, 0), b=0)
    for s in (1, -1):
        m.boite(0.008, 0.008, 0.045, P(0xC9695A, usure=0), at=(0.01, 0.025 * s, 0), b=0, pied=True)
        m.boule(0.007, P(0x1A1A1E, usure=0), at=(0.112, 0.036 * s, 0.192), seg=4)


def aile(s):
    def f(m):
        # Repliée contre le flanc, dans le repère du corps ; articulée sur l'épaule.
        m.plaque([(0.055, 0.0), (0.02, 0.055 * s), (-0.10, 0.050 * s), (-0.17, 0.018 * s), (-0.06, 0.0)][:: s], 0.010, lambda p: P(0x4A5460, usure=0) if p.x < -0.07 else P(0x8A949F, usure=0), at=(0.02, 0.055 * s, 0.128), rot=(-52 * s, 0, 0), b=0)

    return f


OUT["aile_g"], OUT["aile_d"] = aile(1), aile(-1)


def noeuds():
    out = {}
    for nom, f in OUT.items():
        m = out[nom] = Modele(ombre=OMBRE, sol=False)
        f(m)
    return out
