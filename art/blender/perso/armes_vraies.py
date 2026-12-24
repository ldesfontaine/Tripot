"""
Les armes des personnages réalistes : mêmes silhouettes et mêmes points d'attache que les jouets, en acier, bois et cuir.
Repère d'une arme : x vers la bouche, y à gauche, z vers le haut, origine au milieu du poing droit.
"""

import math

import numpy as np
from mathutils import Euler, Matrix

import atours as A
import usine as U
from tripot.squelette import NOMS, POING, RANG, VERS_REPOS, ZERO

MAIN = np.array(VERS_REPOS["main_d"] @ Matrix.Translation(ZERO["main_d"] + POING["d"]) @ Matrix.Rotation(math.radians(90), 4, "Y"))


def place(at, rot=(0, 0, 0)):
    m = np.array(Matrix.Translation(at) @ Euler([math.radians(x) for x in rot]).to_matrix().to_4x4())
    return MAIN @ m


class Arme:
    def __init__(self, M):
        self.M, self.pieces = M, []
        self.w = np.zeros(len(NOMS))
        self.w[RANG["main_d"]] = 1

    def met(self, nom, hauts, bas, ecart=0.004, lueur=0.0, densite=1.0):
        n = len(bas["pos"])
        bas["w"], bas["teinte"], bas["lueur"], bas["densite"] = np.tile(self.w, (n, 1)), np.zeros(n), np.full(n, lueur), densite
        self.pieces.append(dict(nom=nom, hauts=hauts, bas=bas, ecart=ecart))

    def bloc(self, nom, d, mat, at, rot=(0, 0, 0), r=0.003, plus=(), faces="abcdef", **k):
        """Pavé aux arêtes rondes ; `plus` : ce qui se cuit dessus (vis, fentes)."""
        m = place(at, rot)
        self.met(nom, [A.boite(nom, m, *d, self.M[mat], r, 4), *plus], (A.boite_ronde if r >= 0.005 else A.boite_bas)(m, *(q - 0.0008 for q in d), *((r,) if r >= 0.005 else ()), faces=faces), **k)

    def tour(self, nom, profil, mat, at, rot=(0, 90, 0), seg=10, points=None, plus=(), **k):
        """Pièce tournée autour de x. `profil` : [(rayon, le long, congé)] ; `points` : ce qu'en garde la version légère."""
        m = place(at, rot)
        o = U.tour(nom, U.profil(profil, 0.0012), 56, self.M[mat], taille=0.1)
        o.data.transform(Matrix(m))
        p = np.array([q[:2] for q in (points or profil)], float)
        s = U.longueurs(p)
        b = U.tour_bas(p, round(seg * 1.8), lambda a, q, S: (a / U.TAU * U.TAU * p[:, 0].max(), q))
        b = U.bouge(b, m)
        a = b["pos"][b["tri"]]
        plein = np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1) > 1e-9
        b["tri"] = b["tri"][plein]
        self.met(nom, [o, *plus], b, **k)

    def vis(self, *ats, r=0.0032):
        """Têtes de vis fendues, posées à plat sur les flancs : (x, z, côté, y)."""
        out = []
        for x, z, c, y in ats:
            m = place((x, c * y, z), (-90 * c, 0, 0))
            t = U.tour("vis", U.profil([(0, 0.0012), (r * 0.8, 0.0011, 0.0005), (r, 0.0003, 0.0003), (r, -0.001)], 0.0003), 20, self.M["acier"], sens=-1)
            out.append(U.disperse("vis", t, [m], self.M["acier"]))
            out.append(A.boite("fente", m @ np.array(Matrix.Translation((0, 0, 0.0010)) @ Matrix.Rotation(x * 40, 4, "Z")), r * 1.6, r * 0.32, 0.0008, self.M["creux"], 0.0001, 1))
        return out


def fusil(M):
    """Un mètre de long : boîtier d'acier, bois au garde-main et à la crosse, canon à bobines de cuivre, lunette, lampe dessous."""
    a = Arme(M)
    b = lambda d, mat, at, rot=(0, 0, 0), r=0.001: A.boite("x", place(at, rot), *d, M[mat], r, 3)
    # Poignée gainée de cuir.
    dans = lambda at, rot, d, mat, l, r=0.0008: A.boite("x", place(at, rot) @ np.array(Matrix.Translation(l)), *d, M[mat], r, 3)
    spire = [dans((-0.004, 0, -0.010), (0, 14, 0), (0.0452, 0.0372, 0.0060), "cuir_noir", (0, 0, z), 0.0026) for z in np.linspace(-0.046, 0.048, 12)]
    a.bloc("poignee", (0.044, 0.036, 0.115), "cuir_noir", (-0.004, 0, -0.010), (0, 14, 0), 0.010, spire, faces="abcef")
    # Boîtier : deux coques vissées, fenêtre, sélecteur, gravure.
    d = [*a.vis((-0.045, 0.058, 1, 0.023), (0.215, 0.058, 1, 0.023), (0.215, 0.090, 1, 0.023), (-0.045, 0.058, -1, 0.023), (0.215, 0.058, -1, 0.023), (0.215, 0.090, -1, 0.023))]
    for c in (1, -1):
        d += [b((0.296, 0.0016, 0.0016), "creux", (0.085, c * 0.0229, 0.0755)), b((0.082, 0.0020, 0.020), "creux", (0.120, c * 0.0226, 0.089), r=0.0007), b((0.074, 0.0030, 0.013), "acier_clair", (0.118, c * 0.0222, 0.089), r=0.001)]
        for x in np.linspace(-0.030, 0.022, 8):
            d.append(b((0.0028, 0.0030, 0.020), "creux", (x, c * 0.0225, 0.090), (0, 18, 0), 0.0006))
    s = place((0.014, 0.0235, 0.056), (-90, 0, 0))
    d.append(U.disperse("selecteur", U.tour("s", U.profil([(0, 0.004), (0.0065, 0.004, 0.001), (0.0075, -0.001)], 0.0004), 24, M["acier"], sens=-1), [s], M["acier"]))
    d.append(b((0.020, 0.004, 0.005), "ambre", (0.022, 0.0262, 0.056), (0, 20, 0), 0.0015))
    v, t = U.lettres("N 07", 0.0085)
    P = np.stack([-v[:, 0] * -1, np.full(len(v), 0.0), v[:, 1]], 1)
    m = place((0.180, 0.0233, 0.0565))
    d.append(U.maillage("gravure", (np.stack([-P[:, 0], P[:, 1], P[:, 2]], 1)) @ m[:3, :3].T + m[:3, 3], t[:, ::-1], mat=M["creux"], lisse=False))
    a.bloc("boitier", (0.300, 0.046, 0.066), "acier_bleui", (0.085, 0, 0.072), r=0.006, plus=d, ecart=0.005)
    a.bloc("dessous", (0.120, 0.050, 0.030), "acier", (0.060, 0, 0.040), r=0.004, plus=a.vis((0.020, 0.040, 1, 0.025), (0.100, 0.040, 1, 0.025), (0.020, 0.040, -1, 0.025), (0.100, 0.040, -1, 0.025)), faces="abce")
    # Pontet et détente.
    u = np.linspace(math.radians(190), math.radians(360), 24)
    p = np.stack([0.038 + 0.030 * np.cos(u), 0 * u, 0.006 + 0.030 * np.sin(u)], 1)
    q = p @ MAIN[:3, :3].T + MAIN[:3, 3]
    o = U.tube("pontet", q, 0.0036, 10, M["acier"])
    o2 = U.tube("detente", np.array([(0.040, 0, 0.026), (0.043, 0, 0.012), (0.036, 0, -0.004), (0.041, 0, -0.012)]) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0026, 8, M["laiton"])
    a.met("pontet", [o], U.tube_bas(q[:: 4], 0.0040, 3, lambda t_, w_: (t_ * 0.10, w_ * 0.024)), 0.003)
    a.met("detente", [o2], U.tube_bas(np.array([(0.040, 0, 0.026), (0.040, 0, 0.005), (0.041, 0, -0.012)]) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0030, 3, lambda t_, w_: (t_ * 0.04, w_ * 0.018)), 0.003)
    # Crosse : deux tiges, un appui-joue de bois, une plaque de caoutchouc striée.
    a.tour("tige_haute", [(0.0085, -0.095), (0.0085, 0.095)], "acier", (-0.155, 0, 0.086), seg=6)
    a.tour("tige_basse", [(0.0070, -0.085), (0.0070, 0.085)], "acier", (-0.150, 0, 0.026), (0, 82, 0), seg=6)
    a.bloc("joue", (0.115, 0.032, 0.030), "bois", (-0.165, 0, 0.096), r=0.011, plus=a.vis((-0.200, 0.092, 1, 0.0165), (-0.130, 0.092, 1, 0.0165)))
    stries = [b((0.0016, 0.0240, 0.0026), "creux", (-0.2668, 0, z), r=0.0004) for z in np.linspace(0.000, 0.092, 13)]
    a.bloc("plaque", (0.034, 0.038, 0.120), "gomme", (-0.250, 0, 0.046), r=0.009, plus=[*stries, b((0.004, 0.0395, 0.122), "laiton", (-0.2345, 0, 0.046), r=0.001)])
    # Garde-main de noyer à ouïes, deux colliers de laiton.
    ouies = [b((0.030, 0.052, 0.009), "creux", (x, 0, 0.074), r=0.004) for x in np.linspace(0.258, 0.402, 4)]
    a.bloc("garde_main", (0.220, 0.048, 0.052), "bois", (0.330, 0, 0.066), r=0.013, plus=[*ouies, b((0.008, 0.0500, 0.054), "laiton", (0.229, 0, 0.066), r=0.013), b((0.008, 0.0500, 0.054), "laiton", (0.431, 0, 0.066), r=0.013)], ecart=0.005)
    # Canon, bobines de cuivre, bouche.
    a.tour("canon", [(0.0135, -0.010), (0.0135, 0.120, 0.002), (0.0120, 0.124, 0.002), (0.0120, 0.290)], "acier", (0.430, 0, 0.076), seg=8, points=[(0.0135, -0.010), (0.0122, 0.290)])
    fil = np.linspace(0, 1, 260)
    for i, x in enumerate((0.485, 0.550, 0.615)):
        h = np.stack([x - 0.0085 + 0.017 * fil, 0.0205 * np.cos(fil * U.TAU * 7), 0.076 + 0.0205 * np.sin(fil * U.TAU * 7)], 1)
        a.tour(f"bobine_{i}", [(0.0135, -0.0125), (0.0228, -0.0125, 0.0006), (0.0228, -0.0095, 0.0006), (0.0190, -0.0095), (0.0190, 0.0095), (0.0228, 0.0095, 0.0006), (0.0228, 0.0125, 0.0006), (0.0135, 0.0125)], "acier", (x, 0, 0.076), seg=9,
               points=[(0.0135, -0.0125), (0.0226, -0.0120), (0.0226, 0.0120), (0.0135, 0.0125)], plus=[U.tube("cuivre", h @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0013, 7, M["cuivre"])])
    a.tour("bouche", [(0.0125, -0.028), (0.0205, -0.024, 0.002), (0.0215, 0.018, 0.002), (0.0195, 0.024, 0.001), (0.0130, 0.024, 0.001), (0.0120, 0.004), (0.0, 0.002)], "ambre", (0.720, 0, 0.076), seg=9,
           points=[(0.0125, -0.028), (0.0208, -0.022), (0.0210, 0.022), (0.0125, 0.024), (0.0, 0.004)])
    # Pile à impulsions : un chargeur courbe, une fenêtre ambrée qui luit.
    a.bloc("pile", (0.070, 0.036, 0.120), "acier", (0.135, 0, -0.005), (0, -12, 0), 0.006, [dans((0.135, 0, -0.005), (0, -12, 0), (0.054, 0.0366, 0.0022), "creux", (-0.003, 0, z), 0.0005) for z in (-0.040, -0.028, -0.016)] + [dans((0.135, 0, -0.005), (0, -12, 0), (0.0725, 0.0385, 0.012), "acier_bleui", (0, 0, -0.056), 0.003)], faces="abcef")
    a.bloc("fenetre", (0.008, 0.026, 0.056), "lueur", (0.1725, 0, -0.010), (0, -12, 0), 0.003, faces="abc", lueur=0.55, densite=0.6)
    # Lunette : tube, tourelles, verres.
    profil = [(0.0, -0.083), (0.0185, -0.083), (0.0212, -0.086, 0.001), (0.0212, -0.060, 0.004), (0.0152, -0.036, 0.005), (0.0152, 0.036, 0.005), (0.0238, 0.066, 0.005), (0.0244, 0.086, 0.001), (0.0212, 0.083), (0.0, 0.080)]
    tourelles = [U.disperse("tourelle", U.tour("t", U.profil([(0, 0.012), (0.0078, 0.012, 0.001), (0.0085, 0.004, 0.001), (0.010, 0.002), (0.010, -0.004)], 0.0005), 30, M["acier"], sens=-1), [place(p_, r_)], M["acier"]) for p_, r_ in (((0.090, 0, 0.158), (0, 0, 0)), ((0.090, 0.016, 0.142), (-90, 0, 0)))]
    a.tour("lunette", profil, "acier_bleui", (0.090, 0, 0.142), seg=10, points=[(0.0, -0.081), (0.0205, -0.084), (0.0205, -0.060), (0.0155, -0.034), (0.0155, 0.034), (0.0240, 0.066), (0.0235, 0.085), (0.0, 0.082)], plus=[*tourelles, *[U.tube("collier", (np.stack([np.full(40, x), 0.0166 * np.cos(np.linspace(0, U.TAU, 40, endpoint=False)), 0.142 + 0.0166 * np.sin(np.linspace(0, U.TAU, 40, endpoint=False))], 1)) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0034, 8, M["laiton"], ferme=True) for x in (0.050, 0.130)]], ecart=0.006)
    for i, x in enumerate((0.050, 0.130)):
        a.bloc(f"pied_{i}", (0.016, 0.020, 0.030), "acier", (x, 0, 0.114), r=0.002, faces="abcf")
    # La lampe, sous le canon : corps strié, bague, verre.
    stri = [b((0.0014, 0.0386, 0.0386), "creux", (x, 0, 0.026), r=0.0190) for x in np.linspace(0.462, 0.512, 9)]
    a.tour("lampe", [(0.0, -0.055), (0.0170, -0.055, 0.002), (0.0190, -0.050, 0.001), (0.0190, 0.030, 0.003), (0.0290, 0.056, 0.003), (0.0290, 0.075, 0.001), (0.0245, 0.0755), (0.0235, 0.066)], "acier_bleui", (0.500, 0, 0.026), seg=10,
           points=[(0.0, -0.055), (0.0188, -0.052), (0.0188, 0.030), (0.0288, 0.056), (0.0288, 0.075), (0.0235, 0.072)], plus=stri)
    a.tour("verre", [(0.0236, 0.0), (0.0, 0.0)], "lueur_claire", (0.570, 0, 0.026), seg=10, lueur=0.9, densite=0.5)
    a.bloc("collier_lampe", (0.050, 0.022, 0.034), "acier", (0.470, 0, 0.050), r=0.003, faces="abc")
    pts = {"bout_arme": (0.775, 0, 0.076), "bout_lampe": (0.582, 0, 0.026)}
    return a, {k: ((MAIN @ np.array([*p, 1.0]))[:3], MAIN[:3, 0]) for k, p in pts.items()}


def matieres(M):
    """Les matières propres aux armes, ajoutées à celles du personnage."""
    from usine import Matiere

    ray = U.rayures("rayures", 700)

    def metal(nom, a, b, use, rug, sale=0.8, force=1.0):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 26.0, 6.0), 0.30, 0.74), a, b)
        ar = m.fois(m.arete(0.0018, 6), m.seuil(m.bruit(lieu, 130.0, 6.0), 0.28, 0.58), force)
        g = m.fois(m.gris(m.peinte(ray, m.place(lieu, (9.0, 9.0, 9.0)))), m.seuil(m.bruit(lieu, 16.0), 0.38, 0.62))
        c = m.mele(m.fois(ar, 0.9), c, use)
        c = m.mele(m.fois(g, 0.45), c, use)
        cr = m.fois(m.seuil(m.creux(0.008), 0.42, 0.90), sale)
        c = m.mele(cr, c, 0x1A1613)
        r = m.plus(m.plus(rug, m.fois(m.seuil(m.bruit(lieu, 40.0, 6.0), 0.40, 0.72), 0.16)), m.fois(g, 0.14))
        M[nom] = m.fin(c, m.lerp(cr, r, 0.85), m.inv(m.fois(cr, 0.7)), m.bosses(m.plus(m.fois(g, -0.5), m.fois(m.bruit(lieu, 300.0, 3.0), 0.3)), 0.35, 0.0005))

    metal("acier_bleui", 0x2C3440, 0x3A4350, 0xA9ADB2, 0.34)
    metal("acier_clair", 0x9A9CA0, 0x7C7F85, 0xDCDCDA, 0.26)
    metal("cuivre", 0xB5683E, 0x8C4A2A, 0xF0B48A, 0.30)

    def simple(nom, c1, c2, rug, use=None, metal_=0.0):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 70.0, 5.0), 0.35, 0.7), c1, c2)
        if use is not None:
            c = m.mele(m.fois(m.arete(0.0016, 6), m.seuil(m.bruit(lieu, 150.0, 5.0), 0.3, 0.6), 0.9), c, use)
        M[nom] = m.fin(c, m.plus(rug, m.fois(m.bruit(lieu, 60.0, 5.0), 0.15)), metal_, m.bosses(m.bruit(lieu, 260.0, 3.0), 0.3, 0.0004))

    simple("tole", 0x5A554E, 0x4A4640, 0.46, 0xC0BAB0, 0.25)
    simple("creux", 0x0B0A0A, 0x14110F, 0.90)
    simple("ambre", 0xC4651F, 0xA85017, 0.48, 0xE8C9A0)
    simple("lueur", 0xF0A85A, 0xE08A3A, 0.35)
    simple("lueur_claire", 0xFFF0D0, 0xFFE8C0, 0.30)
    m = Matiere("bois")
    lieu = m.lieu()
    v = m.n("Mapping", {"Vector": lieu, "Rotation": tuple(Matrix(MAIN).to_3x3().inverted().to_euler())})
    v = m.n("Mapping", {"Vector": v, "Scale": (1.6, 11.0, 11.0)})
    c = m.mele(m.seuil(m.bruit(v, 9.0, 7.0, 0.62), 0.30, 0.72), 0x4A2A18, 0x8A5634)
    ar = m.fois(m.arete(0.004, 6), m.seuil(m.bruit(lieu, 80.0, 6.0), 0.34, 0.60))
    c = m.mele(m.fois(ar, 0.7), c, 0xC09468)
    c = m.mele(m.fois(m.seuil(m.creux(0.012), 0.40, 0.88), 0.8), c, 0x1A100A)
    M["bois"] = m.fin(c, m.plus(0.40, m.fois(m.bruit(lieu, 50.0, 5.0), 0.22)), 0.0, m.bosses(m.bruit(v, 20.0, 6.0), 0.25, 0.0008))
    return M


def canon(M):
    """Canon court à air comprimé : un gros fût cerclé, une bonbonne dessous, un manomètre, un tuyau."""
    a = Arme(M)
    b = lambda d, mat, at, rot=(0, 0, 0), r=0.001: A.boite("x", place(at, rot), *d, M[mat], r, 3)
    monde = lambda p: np.asarray(p, float) @ MAIN[:3, :3].T + MAIN[:3, 3]
    rond = lambda x, r, n=72: monde(np.stack([np.full(n, x), r * np.cos(np.linspace(0, U.TAU, n, endpoint=False)), 0.092 + r * np.sin(np.linspace(0, U.TAU, n, endpoint=False))], 1))
    gaine = [A.boite("x", place((-0.004, 0, -0.010), (0, 14, 0)) @ np.array(Matrix.Translation((0, 0, z))), 0.0452, 0.0372, 0.0060, M["cuir_noir"], 0.0026, 3) for z in np.linspace(-0.048, 0.050, 12)]
    a.bloc("poignee", (0.044, 0.036, 0.120), "cuir_noir", (-0.004, 0, -0.010), (0, 14, 0), 0.010, gaine, faces="abcef")
    d = [*a.vis((-0.080, 0.060, 1, 0.042), (0.060, 0.060, 1, 0.042), (0.060, 0.122, 1, 0.042), (-0.080, 0.122, 1, 0.042), (-0.080, 0.060, -1, 0.042), (0.060, 0.060, -1, 0.042), (0.060, 0.122, -1, 0.042), (-0.080, 0.122, -1, 0.042), r=0.0045)]
    d += [b((0.120, 0.0020, 0.0020), "creux", (-0.010, c * 0.0418, z)) for c in (1, -1) for z in (0.071, 0.113)]
    d += [b((0.0035, 0.060, 0.004), "creux", (x, 0, 0.140), (0, 0, 0), 0.0008) for x in np.linspace(-0.070, 0.040, 10)]
    a.bloc("boitier", (0.180, 0.084, 0.100), "acier_bleui", (-0.010, 0, 0.090), r=0.010, plus=d, ecart=0.005)
    a.bloc("culasse", (0.060, 0.074, 0.084), "gomme", (-0.112, 0, 0.088), r=0.016, plus=[b((0.0026, 0.060, 0.070), "creux", (-0.1405, 0, 0.088), r=0.001)], ecart=0.005)
    # Le fût : tôle peinte, trois cercles de laiton, bouche évasée.
    cercles = [U.tube("cercle", rond(x, 0.0672), 0.0052, 10, M["laiton"], ferme=True) for x in (0.092, 0.200, 0.312)]
    rivets = []
    for x in (0.120, 0.285):
        for t in np.linspace(0, U.TAU, 14, endpoint=False):
            m = MAIN @ U.repere((x, 0.0662 * math.cos(t), 0.092 + 0.0662 * math.sin(t)), (1, 0, 0), (0, math.cos(t), math.sin(t)))
            rivets.append(m)
    clou = U.tour("rivet", U.profil([(0, 0.0024), (0.0030, 0.0020, 0.0010), (0.0046, 0.0002, 0.0006), (0.0046, -0.001)], 0.0004), 14, M["acier"], sens=-1)
    cercles.append(U.disperse("rivets", clou, rivets, M["acier"]))
    a.tour("fut", [(0.040, 0.0), (0.066, 0.0, 0.004), (0.066, 0.250, 0.006), (0.078, 0.262, 0.004), (0.080, 0.322, 0.004), (0.072, 0.330, 0.002), (0.054, 0.330, 0.004), (0.051, 0.318), (0.051, 0.120), (0.0, 0.118)], "tole", (0.080, 0, 0.092), seg=16,
           points=[(0.040, 0.0), (0.066, 0.002), (0.067, 0.248), (0.079, 0.264), (0.0795, 0.322), (0.062, 0.3305), (0.0515, 0.318), (0.051, 0.120), (0.0, 0.118)], plus=cercles, ecart=0.008)
    a.tour("bague", [(0.0785, 0.272), (0.0825, 0.276, 0.001), (0.0825, 0.314, 0.001), (0.0790, 0.318)], "ambre", (0.080, 0, 0.092), seg=16, points=[(0.0785, 0.273), (0.0823, 0.276), (0.0823, 0.314), (0.0790, 0.317)])
    # La bonbonne d'air, que tient la main gauche : cuir lacé au milieu.
    manche = [U.tube("tour", monde(np.stack([np.full(48, x), 0.0372 * np.cos(np.linspace(0, U.TAU, 48, endpoint=False)), -0.006 + 0.0372 * np.sin(np.linspace(0, U.TAU, 48, endpoint=False))], 1)), 0.0030, 8, M["cuir"], ferme=True) for x in np.linspace(0.150, 0.252, 20)]
    a.tour("bonbonne", [(0, 0.0), (0.024, 0.004, 0.004), (0.036, 0.022, 0.010), (0.036, 0.190, 0.012), (0.018, 0.214, 0.004), (0.0, 0.218)], "ambre", (0.100, 0, -0.006), seg=12, points=[(0, 0.0), (0.024, 0.004), (0.0365, 0.024), (0.0365, 0.188), (0.018, 0.214), (0, 0.218)], plus=manche, ecart=0.006)
    a.bloc("bride", (0.050, 0.050, 0.034), "acier", (0.290, 0, 0.014), r=0.004, plus=a.vis((0.290, 0.014, 1, 0.025), (0.290, 0.014, -1, 0.025), r=0.005), faces="abcf")
    # Manomètre : un cadran clair, une aiguille.
    m = MAIN @ U.repere((-0.010, 0.0425, 0.108), (1, 0, 0), (0, 1, 0))
    c = U.tour("manometre", U.profil([(0.0, 0.006), (0.0205, 0.006), (0.0215, 0.016, 0.001), (0.0265, 0.016, 0.002), (0.0265, -0.002)], 0.0008), 48, M["laiton"], sens=-1)
    c.data.transform(Matrix(m))
    cad = U.tour("cadran", U.profil([(0.0, 0.0070), (0.0205, 0.0070)], 0.002), 40, M["fil"], sens=-1)
    cad.data.transform(Matrix(m))
    ai = [A.boite("aiguille", m @ np.array(Matrix.Translation((0, 0, 0.0085)) @ Matrix.Rotation(0.7, 4, "Z") @ Matrix.Translation((0.006, 0, 0))), 0.020, 0.0020, 0.0010, M["ambre"], 0.0003, 1)]
    ai += [A.boite("trait", m @ np.array(Matrix.Rotation(x, 4, "Z") @ Matrix.Translation((0.0170, 0, 0.0075))), 0.0050, 0.0012, 0.0008, M["creux"], 0.0002, 1) for x in np.linspace(-0.6, 3.7, 12)]
    bas = U.bouge(U.tour_bas(np.array([(0.0, 0.0085), (0.0205, 0.0085), (0.0262, 0.016), (0.0268, -0.002)]), 12, lambda t, s, S: (0.05 + s * np.cos(t), 0.05 + s * np.sin(t))), m)
    t = bas["pos"][bas["tri"]]
    bas["tri"] = bas["tri"][np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) > 1e-9][:, ::-1]
    bas["nor"] = -bas["nor"]
    a.met("manometre", [c, cad, *ai], bas, 0.005)
    # Tuyau de caoutchouc annelé.
    p = A.reechantillonne(A.doux(A.reechantillonne(np.array([(-0.060, -0.030, 0.050), (-0.055, -0.062, 0.020), (-0.010, -0.066, -0.020), (0.055, -0.050, -0.026), (0.108, -0.010, -0.006)]), 60)[0], 6, False), 120)[0]
    o = U.tube("tuyau", monde(p), lambda t: 0.0092 + 0.0012 * math.sin(t * 240), 12, M["gomme"])
    a.met("tuyau", [o], U.tube_bas(monde(p[:: 17]), 0.0100, 5, lambda t_, w_: (t_ * 0.24, w_ * 0.060)), 0.005)
    return a, {"bout_arme": ((MAIN @ np.array([0.420, 0, 0.092, 1.0]))[:3], MAIN[:3, 0])}


def pistolet(M):
    """Pistolet à fléchettes : crosse gainée, barillet de laiton à six fléchettes, canon court, guidon."""
    a = Arme(M)
    b = lambda d, mat, at, rot=(0, 0, 0), r=0.001: A.boite("x", place(at, rot), *d, M[mat], r, 3)
    monde = lambda p: np.asarray(p, float) @ MAIN[:3, :3].T + MAIN[:3, 3]
    plaquette = [A.boite("x", place((-0.004, 0, -0.008), (0, 14, 0)) @ np.array(Matrix.Translation((0, c * 0.0165, -0.004))), 0.036, 0.006, 0.086, M["bois"], 0.0028, 4) for c in (1, -1)]
    plaquette += a.vis((-0.004, -0.010, 1, 0.0200), (-0.004, -0.010, -1, 0.0200), r=0.0042)
    a.bloc("poignee", (0.044, 0.036, 0.110), "acier_bleui", (-0.004, 0, -0.010), (0, 14, 0), 0.009, plaquette, faces="abcef")
    d = [*a.vis((-0.022, 0.066, 1, 0.019), (0.122, 0.066, 1, 0.019), (-0.022, 0.066, -1, 0.019), (0.122, 0.066, -1, 0.019), r=0.0036)]
    d += [b((0.160, 0.0016, 0.0016), "creux", (0.050, c * 0.0189, 0.054)) for c in (1, -1)]
    d += [b((0.0026, 0.0386, 0.016), "creux", (x, 0, 0.080), (0, 14, 0), 0.0006) for x in np.linspace(-0.030, -0.006, 6)]
    a.bloc("boitier", (0.170, 0.038, 0.046), "acier_bleui", (0.050, 0, 0.066), r=0.006, plus=d)
    a.bloc("chien", (0.030, 0.012, 0.028), "acier", (-0.036, 0, 0.094), (0, -28, 0), 0.004, faces="abcdf")
    u = np.linspace(math.radians(190), math.radians(360), 24)
    q = monde(np.stack([0.034 + 0.026 * np.cos(u), 0 * u, 0.014 + 0.026 * np.sin(u)], 1))
    a.met("pontet", [U.tube("pontet", q, 0.0034, 10, M["acier"])], U.tube_bas(q[::4], 0.0038, 3, lambda t_, w_: (t_ * 0.09, w_ * 0.022)), 0.003)
    g = np.array([(0.036, 0, 0.040), (0.040, 0, 0.022), (0.034, 0, 0.006), (0.038, 0, -0.002)])
    a.met("detente", [U.tube("detente", monde(g), 0.0024, 8, M["laiton"])], U.tube_bas(monde(g[[0, 1, 3]]), 0.0028, 3, lambda t_, w_: (t_ * 0.04, w_ * 0.017)), 0.003)
    # Barillet cannelé, six fléchettes à empennage.
    can = [A.boite("cannelure", place((0.062, 0, 0.052)) @ np.array(Matrix.Rotation(t, 4, "X") @ Matrix.Translation((0.004, 0, 0.0425))), 0.034, 0.0080, 0.0050, M["creux"], 0.002, 3) for t in np.linspace(0, U.TAU, 6, endpoint=False) + 0.52]
    fl = []
    for t in np.linspace(0, U.TAU, 6, endpoint=False):
        o = U.tour("flechette", U.profil([(0, 0.020), (0.0045, 0.012, 0.002), (0.0078, 0.002, 0.002), (0.0078, -0.010)], 0.0008), 20, M["ambre"], sens=-1)
        o.data.transform(Matrix(MAIN @ U.repere((0.092, 0.027 * math.cos(t), 0.052 + 0.027 * math.sin(t)), (0, 1, 0), (1, 0, 0))))
        fl.append(o)
    a.tour("barillet", [(0.0, -0.028), (0.034, -0.028, 0.003), (0.042, -0.020, 0.003), (0.042, 0.026, 0.002), (0.036, 0.028, 0.001), (0.0, 0.028)], "laiton", (0.062, 0, 0.052), seg=12, points=[(0.0, -0.028), (0.036, -0.028), (0.042, -0.020), (0.042, 0.027), (0.0, 0.030)], plus=can + fl, ecart=0.012)
    a.tour("canon", [(0.0160, -0.052), (0.0160, 0.040, 0.002), (0.0140, 0.044, 0.001), (0.0140, 0.075)], "acier", (0.130, 0, 0.074), seg=8, points=[(0.0160, -0.052), (0.0142, 0.075)], plus=[b((0.050, 0.004, 0.006), "acier_bleui", (0.150, 0, 0.0895))])
    a.tour("bouche", [(0.0135, -0.016), (0.0215, -0.013, 0.002), (0.0220, 0.012, 0.002), (0.0190, 0.017, 0.001), (0.0115, 0.017, 0.001), (0.0105, 0.004), (0.0, 0.002)], "ambre", (0.214, 0, 0.074), seg=9, points=[(0.0135, -0.016), (0.0216, -0.012), (0.0214, 0.014), (0.0112, 0.017), (0.0, 0.004)])
    a.bloc("guidon", (0.012, 0.006, 0.016), "acier", (0.198, 0, 0.097), r=0.002, faces="abcd")
    return a, {"bout_arme": ((MAIN @ np.array([0.250, 0, 0.074, 1.0]))[:3], MAIN[:3, 0])}


def matraque(M):
    """Souple, gainée de cuir cousu, poignée de liège, bout plombé, dragonne. Elle dépasse au-dessus du poing."""
    a = Arme(M)
    q = Matrix.Rotation(math.radians(22), 4, "Y")
    m = MAIN @ np.array(q)
    prof = [(0.0, -0.085), (0.0235, -0.084, 0.004), (0.0245, -0.074, 0.004), (0.0180, -0.060, 0.004), (0.0172, 0.050, 0.004), (0.0215, 0.062, 0.003), (0.0200, 0.074, 0.004), (0.0205, 0.200, 0.02), (0.0290, 0.300, 0.02), (0.0300, 0.350, 0.012), (0.0200, 0.378, 0.008), (0.0, 0.386)]
    o = U.tour("gaine", U.profil(prof, 0.0015), 48, M["cuir_noir"], taille=0.1)
    o.data.transform(Matrix(m))
    # Le liège, en huit rondelles.
    liege = []
    for z0 in np.linspace(-0.056, 0.036, 8):
        r = U.tour("liege", U.profil([(0.0150, z0), (0.0196, z0 + 0.0006, 0.002), (0.0196, z0 + 0.0124, 0.002), (0.0150, z0 + 0.0130)], 0.001), 44, M["liege"], taille=0.1)
        r.data.transform(Matrix(m))
        liege.append(r)
    t = np.linspace(0, 1, 400)
    R = np.interp(0.085 + t * 0.215, [z for _, z, *_ in prof[6:]], [r for r, *_ in prof[6:]]) + 0.0002
    tresse = []
    for k in range(4):
        for s in (1, -1):
            an = s * t * U.TAU * 3.2 + k * U.TAU / 4
            p = np.stack([(R + 0.0010 + 0.0008 * np.sin(t * 160 + s)) * np.cos(an), (R + 0.0010) * np.sin(an), 0.085 + t * 0.215], 1)
            tresse.append(U.tube("tresse", p @ m[:3, :3].T + m[:3, 3], 0.0016, 6, M["cuir"], 0.05))
    bagues = []
    for z0 in (0.082, 0.302):
        rr = float(np.interp(z0 + 0.008, [z for _, z, *_ in prof], [r for r, *_ in prof]))
        g = U.tour("bague", U.profil([(rr - 0.002, z0), (rr + 0.0032, z0 + 0.001, 0.0015), (rr + 0.0032, z0 + 0.015, 0.0015), (rr - 0.002, z0 + 0.016)], 0.0008), 44, M["laiton"], taille=0.1)
        g.data.transform(Matrix(m))
        bagues.append(g)
    pts = np.array([(0.0, -0.085), (0.0240, -0.080), (0.0195, -0.058), (0.0195, 0.048), (0.0215, 0.064), (0.0215, 0.200), (0.0295, 0.300), (0.0302, 0.350), (0.0190, 0.380), (0.0, 0.387)])
    b = U.bouge(U.tour_bas(pts, 9, lambda t_, q_, S: (t_ * 0.026, q_)), m)
    x = b["pos"][b["tri"]]
    b["tri"] = b["tri"][np.linalg.norm(np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]), axis=1) > 1e-9]
    a.met("matraque", [o, *liege, *tresse, *bagues], b, 0.006)
    t = np.linspace(0, U.TAU, 50, endpoint=False)
    p = np.stack([-0.026 * np.sin(t), 0.012 * np.sin(t * 2), -0.116 + 0.034 * np.cos(t)], 1) @ m[:3, :3].T + m[:3, 3]
    a.met("dragonne", [U.tube("dragonne", p, 0.0026, 8, M["cuir"], 0.05, ferme=True)], U.tube_bas(np.concatenate([p[::7], p[:1]]), 0.0030, 3, lambda t_, w_: (t_ * 0.19, w_ * 0.018)), 0.003)
    return a, {"bout_arme": ((m @ np.array([0, 0, 0.36, 1.0]))[:3], m[:3, 2])}
