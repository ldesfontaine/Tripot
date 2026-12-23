"""Costaud : casque rond, moustache, gilet à plaques, épaulières, genouillères, sac et couverture roulée, lampe d'épaule. Visage inventé."""

import math

import bpy
import numpy as np

import armes_vraies
import atours as A
import couture as K
import usine as U
from corps import cible
from mannequin import AXES, BRAS, COTES, POIGNETS, Classe, arrondi, botte, ceinture, coque, dome, dome_bas, etui, fige, lunettes, os_poids, patron, plaque
from matieres import Penderie
from tireur import pres_du_poignet
from tripot.squelette import REPOS_MONDE

J, V = "male-young", "male-old"
MORPHO = {
    f"macrodetails/universal-{J}-maxmuscle-maxweight": 0.35, f"macrodetails/universal-{J}-maxmuscle-averageweight": 0.35, f"macrodetails/universal-{V}-maxmuscle-maxweight": 0.15, f"macrodetails/universal-{V}-maxmuscle-averageweight": 0.15,
    f"macrodetails/caucasian-{J}": 0.6, f"macrodetails/african-{J}": 0.1, f"macrodetails/caucasian-{V}": 0.3,
    "head/head-square": 0.5, "head/head-scale-horiz-incr": 0.2, "chin/chin-width-incr": 0.5, "chin/chin-prominent-incr": 0.3, "nose/nose-scale-horiz-incr": 0.4, "nose/nose-hump-incr": 0.3,
    "neck/neck-scale-horiz-incr": 0.4, "eyebrows/eyebrows-trans-down": 0.3, "cheek/*cheek-volume-incr": 0.2,
}
TAILLE_Z = 1.035


def patron_chemise(c, niveau):
    """Chemise de grosse toile, rentrée sous la ceinture, manches amples jusqu'aux gants."""
    poses = [K.leve(76, 70, 15, 12), K.leve(56, 45, 8, 4), {}]
    zone = lambda v, w: ((w[:, BRAS].sum(1) > 0.5) | (v[:, 2] > 0.88)) & (v[:, 2] < 1.58)
    haut = lambda p: abs(p[1]) < 0.18 and p[2] > 1.3
    plans = [((0, 0, 0.978), (0, 0, -1), lambda p: abs(p[1]) < 0.28), ((-0.01, 0, 1.485), (0.30, 0, 1), haut)]
    plans += [(tuple(at + ax * 0.030), tuple(-ax), lambda p, at=at: np.linalg.norm(p - at) < 0.14) for at, ax in zip(POIGNETS, AXES)]
    large = lambda v, w: 0.009 + 0.008 * w[:, BRAS].sum(1) * np.clip((pres_du_poignet(v) - 0.045) / 0.05, 0, 1) - 0.004 * (pres_du_poignet(v) < 0.06)
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, large)
    r = c.pose(points=v, poids=w)
    b = w[:, BRAS].sum(1)
    long = pres_du_poignet(r)
    tenu = np.zeros(len(r))
    tenu[(b < 0.3) & (np.abs(r[:, 2] - TAILLE_Z) < 0.013)] = 1
    tenu[(b < 0.3) & (r[:, 2] + 0.3 * r[:, 0] > 1.465)] = 1
    tenu[(b > 0.5) & (long < long[b > 0.5].min() + 0.016)] = 1
    coude = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"avantbras_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.50 + 0.55 * np.exp(-((coude / 0.14) ** 2)) + 0.25 * np.exp(-(((r[:, 2] - 1.12) / 0.07) ** 2)) * (b < 0.4)
    ample[(b < 0.3) & (r[:, 2] > 1.36)] = 0.15
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.115, ample_carte=np.clip(ample, 0, 1), raide=24, plie=1.8, images=30, repos=14)


def patron_pantalon(c, niveau):
    """Pantalon de travail, large, rentré dans les bottes."""
    poses = [K.leve(50, 40, 34), K.leve(50, 40, 16), {}]
    zone = lambda v, w: (w[:, BRAS].sum(1) < 0.5) & (v[:, 2] < 1.09) & (v[:, 2] > 0.16)
    plans = [((0, 0, 1.066), (0, 0, 1), None), ((0, 0, 0.230), (0, 0, -1), None)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.002 + 0.019 * np.clip((v[:, 2] - 0.300) / 0.06, 0, 1))
    r = c.pose(points=v, poids=w)
    tenu = np.where((r[:, 2] > 1.020) | (r[:, 2] < 0.300), 1.0, 0.0)
    genou = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"tibia_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.55 + 0.50 * np.exp(-((genou / 0.14) ** 2)) + 0.45 * np.exp(-(((r[:, 2] - 0.36) / 0.05) ** 2))
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.10, ample_carte=np.clip(ample, 0, 1), raide=25, plie=2.2, images=30, repos=16)


def matieres():
    M = Penderie("young_caucasian_male/young_lightskinned_male_diffuse.png", teint=0xE2AC88, hale=0.7, iris="grey", gants=(0x2C2622, 0x443A32), cheveux=(0x241813, 0x6A4A34))
    M.tissu("veste", 0x5A4C3E, 0x8E7C66, 0x201A14, 0.92, 420.0, 1.3)
    M.tissu("sombre", 0x3E3A38, 0x6E6862, 0x181614, 0.92, 420.0, 1.2)
    M.tissu("gilet", 0x33312F, 0x625C54, 0x100F0E, 0.90, 300.0, 0.5)
    M.tissu("sangle", 0x4A4036, 0x80705C, 0x1A1510, 0.88, 900.0, 0.3)
    M.tissu("laine", 0x6A5340, 0xA08A70, 0x2A2018, 0.96, 240.0, 1.0)
    M.tissu("foulard", 0x6A3428, 0x9A6450, 0x260F0B, 0.94, 300.0, 1.0)
    M.tissu("laine_raie", 0xB9A88C, 0xD8CBB2, 0x5A4C3C, 0.96, 240.0, 1.0)
    M.simple("casque", 0x4A4C50, 0x3C3E42, 0.46, 0.55, 0xB4B4B0, 260.0, 0.4)
    M.simple("plastron", 0x3C3A3A, 0x2C2B2C, 0.52, 0.35, 0x9A948A, 300.0, 0.4)
    M.simple("verre", 0x2A3440, 0x1C242E, 0.10, 0.0)
    return M


INCL = math.radians(8)
CASQUE = np.array([-0.010, 0.0, 1.630])
CH, CV = np.array([math.cos(INCL), 0, math.sin(INCL)]), np.array([-math.sin(INCL), 0, math.cos(INCL)])


def habille(P, M, dit):
    P.mains(({2: (30, 42, 22), 3: (60, 72, 42), 4: (64, 74, 44), 5: (68, 72, 44)}, (18, 26, 22)), ({2: (24, 28, 16), 3: (29, 33, 18), 4: (33, 36, 20), 5: (37, 38, 22)}, (8, 14, 12)))
    P.tete(lambda v: ((v - CASQUE) @ CV > 0.012) | (v[:, 2] < 1.480))
    P.gants(bord=0.95)
    objs, bas = P.haut("chemise", dos=False)
    P.met("chemise", objs, bas, 0.012, densite=0.85)
    objs, bas = P.bas(bottes=0.268, genoux=None, poches=((0.03, 0.205, 0.720, 0.125, 0.165),))
    P.met("pantalon", objs, bas, 0.013, densite=0.8)
    dit("vêtements")
    soulier = P.c.ajuste("clothes/shoes04")
    poids = P.c.nos_poids(soulier[4])
    vs = P.c.pose(points=soulier[0], poids=poids)
    for s, sg in COTES:
        botte(P, M, s, sg, (*soulier[:4], poids), vs, P.corps, haut=0.315, cuir="cuir_noir", droit=True)
        genouillere(P, M, s)
        epauliere(P, M, s, sg)
    p, n = ceinture(P, M, [P.buste, P.pant], TAILLE_Z, large=0.050, cuir="cuir_noir")
    for q, x in enumerate(((64, 0.078, 0.105, 0.040), (-62, 0.078, 0.105, 0.040))):
        etui(P, M, q, p, n, *x, cuir="cuir_noir")
    gilet(P, M)
    sac(P, M)
    lampe(P, M)
    col(P, M)
    gants_longs(P, M)
    casque(P, M)
    moustache(P, M)
    P.dessous = {"chemise": ["flancs", "plastron", "bretelle_g", "bretelle_d", "epauliere_g", "epauliere_d", "manchette_g", "manchette_d", "ceinture"], "pantalon": ["chemise", "genou_g", "genou_d", "tige_g", "tige_d"], "tete": ["casque", "foulard"], "flancs": ["plastron"]}
    dit("équipement")


def gilet(P, M):
    """Deux plaques, une large bande élastique qui les tient aux flancs, deux bretelles ; la couleur du joueur en travers du ventre."""
    c0 = np.array([-0.006, 0, 1.165])
    objs, b, peau = A.manchon("flancs", [P.buste], c0, (0, 0, 1), (1, 0, 0), (0, 1, 0), -0.070, 0.070, 0.0055, M["gilet"], M["fil_sombre"], jeu=0.004, loin=0.6, n=240, rangs=26, seg=22, marge=0.006)
    P.met("flancs", objs, b, 0.013, surface=P.buste)
    ext = A.Surface(*_grille(peau, np.linspace(-0.069, 0.069, 24), 240), None)
    p = peau(-0.053)
    objs, b = A.ruban("bande", p, A.unit((p - c0) * (1, 1, 0)), 0.030, 0.0022, M["teinte"], ferme=True, bas=22, fil=M["fil"], marge=0.003)
    P.met("bande", objs, b, 0.006, surface=P.buste, teinte=1.0, avance=0.006)
    # La plaque de devant épouse la poitrine, et dépasse la bande.
    creneaux = lambda u, v: 0.0022 * (np.abs(((v * 4.5) % 1) - 0.5) < 0.30) * (np.abs(u) < 0.90) * (v < 0.42) - 0.0010
    objs, b = plaque("plastron", P.fin, (0.16, 0, 1.272), (0, 1, 0), 0.285, 0.280, 0.026, M["gilet"], M["fil_sombre"], bombe=0.006, motif=creneaux, n=44, bas=(4, 5), dehors=0.004, marge=4)
    P.met("plastron", objs, b, 0.010, surface=P.buste)
    s_plaque = A.Surface(b["pos"], b["tri"], None)
    # Trois poches de chargeurs, et une fermeture de cuir.
    for k, y in enumerate((-0.088, 0.0, 0.088)):
        q = s_plaque.rayon((0.6, y, 1.205), (-1, 0, 0))
        m = np.eye(4)
        n = A.unit(q[1] * (1, 1, 0.1))
        m[:3, 1], m[:3, 0], m[:3, 2] = n, A.unit(np.cross(n, (0, 0, 1.0))), np.cross(A.unit(np.cross(n, (0, 0, 1.0))), n)
        l, e, h = 0.076, 0.030, 0.112
        m[:3, 3] = q[0] + n * (e / 2 + 0.001)
        r = m.copy()
        r[:3, 3] = m[:3, 3] + m[:3, 2] * h * 0.27 + n * 0.002
        o = [A.boite("chargeur", m, l, e, h, M["gilet"], 0.008, 5), A.boite("rabat", r, l + 0.004, e + 0.004, h * 0.48, M["gilet"], 0.007, 5), A.boite("patte", _decale(r, 0, e / 2 + 0.004, -h * 0.19), 0.022, 0.004, 0.052, M["cuir_noir"], 0.0015, 3)]
        t = _decale(r, 0, e / 2 + 0.0023, 0)
        s = arrondi(np.array([(-l / 2 + 0.006, -h * 0.24 + 0.006), (l / 2 - 0.006, -h * 0.24 + 0.006), (l / 2 - 0.006, h * 0.24 - 0.008), (-l / 2 + 0.006, h * 0.24 - 0.008)]), 0.006)
        o.append(A.points_de_couture("rabat_fil", np.array([t[:3, 3] + t[:3, 0] * x + t[:3, 2] * y_ for x, y_ in s]), n, M["fil_sombre"], ferme=True))
        P.met(f"chargeur_{k}", o, A.boite_bas(m, l + 0.003, e + 0.003, h + 0.001, faces="abcde"), 0.007, surface=P.buste, densite=0.85)
    # Bretelles, de la plaque à l'omoplate.
    for s, sg in COTES:
        pts = []
        for x, z in ((0.40, 1.385), (0.30, 1.42), (0.18, 1.46), (0.05, 1.50), (-0.06, 1.50), (-0.18, 1.46), (-0.30, 1.40), (-0.40, 1.32)):
            q = P.buste.rayon(np.array([x, 0.098 * sg, z + abs(x) * 0.35 + 0.10]), A.unit(np.array([-x, 0, 1.24 - z - abs(x) * 0.2 - 0.05])), 1.2)
            if q:
                pts.append((q[0] + q[1] * 0.008, q[1]))
        L = A.reechantillonne(np.array([x[0] for x in pts]), 60)[0]
        L = A.doux(L, 4, False)
        N = A.unit(np.array([P.buste.pres(x)[1] for x in L]))
        objs, b = A.ruban(f"bretelle", L, A.doux(N, 5, False), 0.052, 0.0085, M["gilet"], bas=9, fil=M["fil_sombre"], bombe=0.002, marge=0.006)
        o2, _ = A.ruban("sangle", L + N * 0.0098, A.doux(N, 5, False), 0.024, 0.0022, M["sangle"], bas=4, fil=M["fil"], marge=0.003)
        P.met(f"bretelle_{s}", [*objs, *o2], b, 0.010, surface=P.buste)
    del ext


def _grille(peau, H, n):
    R = np.array([peau(h) for h in H])
    f, _, _ = U.grille(len(H), n, True)
    return R.reshape(-1, 3), f


def _decale(m, x, y, z):
    r = m.copy()
    r[:3, 3] = m[:3, 3] + m[:3, 0] * x + m[:3, 1] * y + m[:3, 2] * z
    return r


def genouillere(P, M, s):
    """Coque de cuir bouilli à trois nervures, deux sangles derrière le genou."""
    ge = np.array(REPOS_MONDE[f"tibia_{s}"].translation)
    c = ge + (-0.016, 0, 0.010)
    for k, dz in enumerate((0.055, -0.055)):
        p = A.tour_de([P.pant], c + (0, 0, dz), (1, 0, 0), (0, 1, 0), 120, flou=4, loin=0.125)
        nn = A.unit((p - c) * (1, 1, 0))
        o, b = A.ruban(f"sangle_genou", p + nn * 0.002, nn, 0.024, 0.0024, M["sangle"], ferme=True, bas=10, fil=M["fil"], marge=0.003)
        P.met(f"sangle_genou_{s}{k}", o, b, 0.007, surface=P.pant, densite=0.7, crans="hm")
    nerv = lambda u, v: 0.0035 * np.exp(-(((np.abs(v) - 0.36) / 0.10) ** 2)) + 0.0035 * np.exp(-((v / 0.10) ** 2))
    o, b = coque("genou", [P.pant], c, -0.085, 0.092, 1.05, 0.009, M["plastron"], bombe=0.014, motif=nerv, jeu=0.005)
    P.met(f"genou_{s}", o, b, 0.009, surface=P.pant)


def epauliere(P, M, s, sg):
    """Trois lames qui se recouvrent, du haut de l'épaule au milieu du bras."""
    m = np.array(REPOS_MONDE[f"bras_{s}"])
    ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1] * sg
    at = m[:3, 3]
    objs, lames = [], []
    n, k = 60, 14
    for i, (b0, b1, e) in enumerate(((-0.150, -0.085, 0.004), (-0.108, -0.035, 0.009), (-0.058, 0.062, 0.014))):
        R = []
        for h in np.linspace(b0, b1, k):
            t = np.linspace(-1.35, 1.35, n)
            # Autour du bras, côté dehors : `yy` regarde vers l'extérieur.
            r = []
            for a in t:
                d = math.cos(a) * yy + math.sin(a) * xx
                o = at + ax * min(h, 0.012)
                d = A.unit(d + ax * max(0, h - 0.012) * 9)
                q = P.veste.rayon(o + d * 0.22, -d, 0.22)
                r.append((q[0] - o) @ d if q else 0.07)
            r = A.doux(np.array(r)[:, None], 5, False)[:, 0]
            o = at + ax * min(h, 0.012)
            R.append([o + A.unit(math.cos(a) * yy + math.sin(a) * xx + ax * max(0, h - 0.012) * 9) * x for a, x in zip(t, np.maximum(r, r.mean() * 0.98))])
        R = np.array(R)
        for _ in range(4):
            R[1:-1] = (R[:-2] + 2 * R[1:-1] + R[2:]) / 4
        N = A.unit(np.cross(np.gradient(R, axis=1), np.gradient(R, axis=0)))
        if (N * (R - at)).sum() < 0:
            N = -N
        u, v = np.linspace(-1, 1, n)[None], np.linspace(-1, 1, k)[:, None]
        q = np.clip(np.minimum((1 - np.abs(u)) * 12, (1 - np.abs(v)) * 5), 0, 1)
        S = R + N * (0.004 + e + 0.0035 * np.sqrt(1 - (1 - q) ** 2) + 0.0014 * np.exp(-(((np.abs(v) - 0.80) / 0.10) ** 2)))[..., None]
        S = np.concatenate([(R[0] + N[0] * (0.001 + e))[None], S, (R[-1] + N[-1] * (0.001 + e))[None]])
        objs.append(A.nappe("lame", S, M["plastron"]))
        for c in (-0.86, 0.86):
            j = int((c + 1) / 2 * (n - 1))
            clou = U.tour("rivet", U.profil([(0, 0.0030), (0.0035, 0.0026, 0.0012), (0.0055, 0.0004, 0.0008), (0.0055, -0.001)], 0.0004), 18, M["laiton"], sens=-1)
            objs.append(U.disperse("rivet", clou, [U.repere(S[k // 2, j], R[k // 2, j] - R[k // 2 - 1, j], N[k // 2, j])], M["laiton"]))
        lames.append((S, N))
    j = np.linspace(0, n - 1, 7).astype(int)
    B = np.stack([lames[0][0][1][j], lames[0][0][-3][j], lames[1][0][-4][j], lames[2][0][5][j], lames[2][0][-3][j]])
    NB = np.stack([lames[0][1][0][j] - ax * 0.4, lames[0][1][-3][j], lames[1][1][-4][j], lames[2][1][5][j], lames[2][1][-1][j]])
    b = A.bas_nappe(B, A.unit(NB))
    t = np.clip(((b["pos"] - at) @ ax + 0.09) / 0.10, 0, 1)[:, None]
    b["w"] = os_poids(**{f"bras_{s}": 1})[None] * (1 - 0.55 * t) + os_poids(**{f"epaule_{s}": 1})[None] * 0.55 * t
    P.met(f"epauliere_{s}", objs, b, 0.012)


def sac(P, M):
    """Sac de toile à rabat, couverture roulée sanglée dessus. Il pend à l'os du sac : il retarde sur les à-coups."""
    dos = P.buste.rayon((-0.6, 0, 1.22), (1, 0, 0))[0][0]
    m = np.eye(4)
    m[:3, 0], m[:3, 1] = (0, 1, 0), (-1, 0, 0)
    l, e, h = 0.300, 0.125, 0.330
    m[:3, 3] = (dos - e / 2 - 0.012, 0, 1.190)
    o = A.boite("sac", m, l, e, h, M["veste"], 0.030, 7)
    # La toile, un peu bosselée par ce qu'il y a dedans.
    o = fige(o, 3)
    v = K.points(o.data)
    w = (v - m[:3, 3])
    v = v + w * (0.030 * np.sin(w[:, 1:2] * 31 + 1) * np.sin(w[:, 2:3] * 27 + 2) + 0.016 * np.sin(w[:, 1:2] * 67 + w[:, 2:3] * 53))
    o.data.vertices.foreach_set("co", v.astype(np.float32).ravel())
    A.attribut(o, "couture", np.zeros(len(v)))
    objs = [o]
    r = _decale(m, 0, 0.006, h * 0.5 - 0.075)
    r2 = A.boite("rabat", r, l + 0.012, e + 0.016, 0.165, M["veste"], 0.026, 6)
    objs.append(r2)
    face = _decale(r, 0, e / 2 + 0.0085, 0)
    s = arrondi(np.array([(-l / 2 + 0.012, -0.070), (l / 2 - 0.012, -0.070), (l / 2 - 0.012, 0.064), (-l / 2 + 0.012, 0.064)]), 0.014)
    objs.append(A.points_de_couture("sac_fil", np.array([face[:3, 3] + face[:3, 0] * x + face[:3, 2] * y for x, y in s]), face[:3, 1], M["fil"], ferme=True))
    for x in (-0.078, 0.078):
        z = np.linspace(0.075, -0.170, 30)
        L = np.array([m[:3, 3] + m[:3, 0] * x + m[:3, 1] * (e / 2 + 0.019 - 0.010 * max(0, (0.0 - q) / 0.17) ** 0.5) + m[:3, 2] * (q + 0.03) for q in z])
        a, _ = A.ruban("patte", L, m[:3, 1], 0.026, 0.0035, M["cuir"], bas=4, fil=M["fil_cuir"])
        objs += a
        q = L[20] + m[:3, 1] * 0.006
        objs.append(U.tube("boucle", np.array([q + m[:3, 0] * i + m[:3, 2] * j for i, j in arrondi(np.array([(-0.018, -0.013), (0.018, -0.013), (0.018, 0.013), (-0.018, 0.013)]), 0.005)]), 0.0024, 8, M["laiton"], 0.05, ferme=True))
    P.met("sac", objs, A.boite_bas(_decale(m, 0, 0.004, 0.002), l + 0.010, e + 0.016, h + 0.004, faces="abcdef"), 0.016, poids=os_poids(sac=0.25, torse=0.75), densite=0.8)
    # Couverture : une spirale aux deux bouts, trois raies claires, deux courroies.
    at = np.array([dos - 0.085, 0, 1.435])
    R, L_ = 0.074, 0.420
    y = np.linspace(-L_ / 2, L_ / 2, 90)
    th = np.linspace(0, U.TAU, 120, endpoint=False)
    rr = R * (1 + 0.02 * np.sin(3 * th)[None] + 0.018 * np.sin(y * 55)[:, None] * np.sin(2 * th + 1)[None] - 0.10 * (np.exp(-(((np.abs(y) - 0.115) / 0.012) ** 2)))[:, None])
    rr = rr * np.clip((L_ / 2 - np.abs(y)) / 0.012, 0, 1)[:, None] ** 0.35
    G = at + np.stack([rr * np.cos(th), np.repeat(y[:, None], 120, 1), rr * np.sin(th)], -1)
    objs = [A.nappe("couverture", G, M["laine"], ferme=True, sens=-1)]
    for y0 in (-0.180, -0.168, 0.168, 0.180, 0.0):
        i = int((y0 + L_ / 2) / L_ * 89)
        n_ = np.stack([np.cos(th), 0 * th, np.sin(th)], 1)
        a, _ = A.ruban("raie", G[i] + n_ * 0.0006, n_, 0.007 if y0 else 0.030, 0.0008, M["laine_raie"], ferme=True, bas=6)
        objs += a
    for y0 in (-0.115, 0.115):
        i = int((y0 + L_ / 2) / L_ * 89)
        n_ = np.stack([np.cos(th), 0 * th, np.sin(th)], 1)
        a, _ = A.ruban("courroie", G[i] + n_ * 0.002, n_, 0.024, 0.0032, M["cuir"], ferme=True, bas=6, fil=M["fil_cuir"])
        objs += a
    for sg in (1, -1):
        t = np.linspace(0, 1, 220)
        a = t * U.TAU * 3.5
        r = R * (0.10 + 0.82 * t)
        objs.append(U.tube("spirale", at + np.stack([r * np.cos(a), np.full(220, sg * (L_ / 2 + 0.001)), r * np.sin(a)], 1), 0.0065, 8, M["laine"], 0.05))
    q = np.linspace(0, U.TAU, 13)
    c, s_ = np.cos(q), np.sin(q)
    rangs = [(-L_ / 2, 0.02), (-L_ / 2, 0.93), (-L_ / 2 + 0.012, 1.0), (L_ / 2 - 0.012, 1.0), (L_ / 2, 0.93), (L_ / 2, 0.02)]
    B = np.array([[at + (R * k * a, y0, R * k * b) for a, b in zip(c, s_)] for y0, k in rangs])
    NB = np.array([[(a * (0.15 if k < 0.5 else 1), np.sign(y0) * (1.5 if k < 0.95 else 0.4), b * (0.15 if k < 0.5 else 1)) for a, b in zip(c, s_)] for y0, k in rangs])
    P.met("couverture", objs, A.bas_nappe(B, A.unit(NB)), 0.012, poids=os_poids(sac=0.25, torse=0.75), densite=0.7)


def lampe(P, M):
    """La lampe d'épaule gauche : un projecteur trapu sur une équerre, tenu par la bretelle."""
    q = P.buste.rayon((0.03, 0.128, 1.9), (0, 0, -1))[0]
    at = q + (0.020, 0.0, 0.062)
    ax = np.array([1.0, 0, 0])
    m = U.repere(at, (0, 1, 0), ax)
    prof = [(0.0, -0.050), (0.030, -0.050, 0.004), (0.036, -0.044, 0.002), (0.036, 0.026, 0.004), (0.050, 0.040, 0.004), (0.050, 0.058, 0.002), (0.043, 0.0585), (0.041, 0.048)]
    c = U.tour("projecteur", U.profil(prof, 0.0015), 60, M["plastron"], taille=0.1)
    c.data.transform(__import__("mathutils").Matrix(m))
    ail = [U.tube("ailette", at + ax * x + 0.037 * np.stack([0 * np.linspace(0, 1, 48), np.cos(np.linspace(0, U.TAU, 48, endpoint=False)), np.sin(np.linspace(0, U.TAU, 48, endpoint=False))], 1), 0.0022, 7, M["plastron"], 0.05, ferme=True) for x in np.linspace(-0.040, 0.012, 6)]
    cage = [U.tube("grille", np.array([at + ax * (0.060 + 0.004 * (1 - (k / 8) ** 2)) + np.array([0, math.cos(a), math.sin(a)]) * k / 8 * 0.044 for k in range(-8, 9)]), 0.0018, 7, M["laiton"], 0.05) for a in (0.785, 2.356)]
    eq = [A.boite("equerre", U.repere(q + (0.012, 0, 0.016), (1, 0, 0), (0, 0, 1)), 0.052, 0.046, 0.036, M["plastron"], 0.006, 4)]
    p = np.array([x[:2] for x in [(0.0, -0.050), (0.034, -0.048), (0.037, 0.026), (0.050, 0.042), (0.050, 0.058), (0.041, 0.052)]])
    b = U.bouge(U.tour_bas(p, 10, lambda a, s, S: (a * 0.045, s)), m)
    P.met("projecteur", [c, *ail, *cage, *eq], b, 0.006, poids=os_poids(torse=0.75, epaule_g=0.25))
    v = U.tour("verre", U.profil([(0.0, 0.052), (0.0415, 0.052)][::-1], 0.002), 40, M["lueur_claire"], taille=0.1)
    v.data.transform(__import__("mathutils").Matrix(m))
    b = U.bouge(U.tour_bas(np.array([(0.0415, 0.0525), (0.0, 0.0535)]), 10, lambda a, s, S: (0.045 + s * np.cos(a), 0.045 + s * np.sin(a))), m)
    a = b["pos"][b["tri"]]
    b["tri"] = b["tri"][np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1) > 1e-9]
    b["lueur"] = np.full(len(b["pos"]), 0.9)
    P.met("verre", [v], b, 0.003, poids=os_poids(torse=0.75, epaule_g=0.25), densite=0.5, avance=0.004, defaut=(1.0, 0.86, 0.62))
    b = A.boite_bas(U.repere(q + (0.012, 0, 0.016), (1, 0, 0), (0, 0, 1)), 0.053, 0.047, 0.037, faces="abcf")
    P.met("equerre", eq, b, 0.004, poids=os_poids(torse=0.75, epaule_g=0.25), densite=0.5, crans="hm")
    P.points = {"bout_lampe": ("torse", at + ax * 0.062, ax)}


def col(P, M):
    """Col de chemise relevé et foulard sombre."""
    at = np.array([-0.010, 0, 1.500])
    x = A.unit(np.array([1, 0, -0.42]))
    z = np.array([0, 0, 1.0])
    # Le cou s'évase vers les épaules : le foulard se mesure à chaque hauteur.
    prof = [(0.0010, 0.020), (0.0070, 0.022), (0.0120, 0.014), (0.0130, 0.002), (0.0110, -0.010), (0.0010, -0.018)]
    contour = lambda h: A.tour_de([P.corps, P.buste], at + z * h, x, (0, 1, 0), 120, flou=3, loin=0.16)
    p = contour(0.0)
    d = A.unit(p - at)
    R = np.array([contour(h) + d * e for e, h in prof])
    t = np.linspace(0, U.TAU, 120, endpoint=False)
    R[1:5] += d * (0.0030 * np.abs(np.sin(t * 6 + np.arange(4)[:, None] * 0.9)) + 0.0032 * np.sin(t * 5 + np.arange(4)[:, None] * 1.7) + 0.002)[..., None]
    g = fige(A.nappe("foulard", R, M["foulard"], ferme=True), 2)
    kj = np.linspace(0, 120, 15).astype(int)[:-1]
    P.met("foulard", [g], A.bas_nappe(R[[0, 1, 3, 5]][:, kj], np.stack([d + z, d + z * 0.8, d, d + z * 0.4])[:, kj], ferme=True), 0.007, poids=os_poids(cou=0.6, torse=0.4))


def gants_longs(P, M):
    """La manchette du gant, qui coiffe la manche."""
    for s, _ in COTES:
        m = np.array(REPOS_MONDE[f"main_{s}"])
        o, b, _ = A.manchon("manchette", [P.corps, P.veste], m[:3, 3], m[:3, 2], m[:3, 0], m[:3, 1], -0.006, 0.105, 0.0046, M["cuir_noir"], M["fil_cuir"], jeu=0.0035, loin=0.11)
        P.met(f"manchette_{s}", o, b, 0.010, poids=os_poids(**{f"avantbras_{s}": 0.85, f"main_{s}": 0.15}))


def casque(P, M):
    """Casque d'acier rond, bord roulé, bande à la couleur du joueur, jugulaire, lunettes de protection relevées."""
    th, ring, S, R, N = dome(P.crane, CASQUE, CH, CV, 0.120, marge=0.020, droit=2.3, rond=2.05, garde=0.012)
    n = len(th)
    c, y = np.cos(th), np.sin(th)
    # Le bord descend sur la nuque et s'évase.
    bas = 0.014 + 0.050 * np.clip(-c, 0, 1) ** 1.5 + 0.012 * np.abs(y) ** 2
    ev = 0.006 + 0.014 * np.clip(-c, 0, 1) + 0.010 * np.clip(c, 0, 1) ** 2
    D = A.unit(R[0] - CASQUE)
    jupe = [R[0] + D * (ev * k**1.6)[:, None] - CV * (bas * k)[:, None] for k in np.linspace(1, 0, 14)[:-1]]
    G = np.concatenate([np.array(jupe), R])
    o = [A.nappe("casque", G, M["casque"], ferme=True), A.nappe("casque_dedans", G[:20] - A.unit(G[:20] - CASQUE) * 0.003, M["cuir_noir"], ferme=True, sens=-1), U.tube("bord", jupe[0], 0.0030, 10, M["casque"], 0.05, ferme=True)]
    for k in range(8):
        j = int((k + 0.5) / 8 * n)
        clou = U.tour("rivet", U.profil([(0, 0.0032), (0.0040, 0.0028, 0.0014), (0.0062, 0.0004, 0.0008), (0.0062, -0.001)], 0.0004), 18, M["casque"], sens=-1)
        o.append(U.disperse("rivet", clou, [U.repere(R[4, j], D[j], N[4, j])], M["casque"]))
    rangs = np.array([0, 7, 13, 24, 36, 48, 60, len(G) - 1])
    NG = A.unit(np.concatenate([np.repeat((D * 0.9 - CV * 0.2)[None], 13, 0), N]))
    b = dome_bas(G, NG, rangs, 18)
    P.met("casque", o, b, 0.008, poids=os_poids(tete=1))
    kj = np.linspace(0, n, 13).astype(int)[:-1]
    b = A.bas_nappe(np.array([G[0] - D * 0.0005, G[10] - D * 0.006])[:, kj], np.array([-D, -D])[:, kj], ferme=True)
    P.met("casque_dedans", [o[1]], b, 0.010, poids=os_poids(tete=1), densite=0.4, crans="hm")
    objs, b = A.ruban("bandeau", R[14] + N[14] * 0.0005, N[14], 0.026, 0.0020, M["teinte"], ferme=True, bas=18, fil=M["fil"], marge=0.003)
    P.met("bandeau", objs, b, 0.004, poids=os_poids(tete=1), teinte=1.0)
    # Jugulaire : des tempes au menton.
    for s in (1, -1):
        j = int((s * 1.45 % U.TAU) / U.TAU * n)
        a0 = jupe[2][j] - D[j] * 0.006
        menton = P.crane.rayon((0.09, 0, 1.30), (0, 0, 1))
        me = (menton[0] if menton else np.array([0.085, 0, 1.50])) - (0, 0, 0.004)
        t = np.linspace(0, 1, 40)[:, None]
        L = a0 * (1 - t) + (me + (0, 0.010 * s, 0)) * t
        c1 = np.array([0.015, 0, 1.575])
        q = []
        for y_ in L:
            d_ = A.unit(y_ - c1)
            q.append(P.crane.rayon(c1 + d_ * 0.25, -d_, 0.25) or P.crane.pres(y_))
        L = A.doux(np.array([y_[0] + y_[1] * 0.0045 for y_ in q]), 4, False)
        L[0] = a0
        nn = A.doux(A.unit(np.array([x[1] for x in q])), 6, False)
        objs, b = A.ruban("jugulaire", L, nn, 0.016, 0.0026, M["cuir"], bas=7, fil=M["fil_cuir"], marge=0.0028)
        P.met(f"jugulaire_{'g' if s > 0 else 'd'}", objs, b, 0.005, poids=os_poids(tete=1))
    lunettes(P, M, R[25], N[25], CH)


def moustache(P, M):
    """Une moustache drue, brossée vers les côtés, et des pattes courtes."""
    g = np.random.default_rng(11)
    # La lèvre du haut : les points que déplace la morphologie qui l'épaissit.
    levre = P.v[cible("mouth/mouth-upperlip-height-incr")[0]]
    z0 = levre[:, 2].mean() + 0.005
    brins, mec = [], []
    for s in (1, -1):
        for _ in range(230):
            y0 = abs(g.normal(0, 0.017)) + 0.001
            z = z0 + 0.0085 * g.uniform(0, 1) * (1 - y0 / 0.055) + 0.001
            long = g.uniform(0.014, 0.024)
            t = np.linspace(0, 1, 9)
            pts = []
            for k in t:
                y, zz = (y0 + long * k * 0.85) * s, z - 0.020 * k**1.5 * (0.55 + y0 * 12) + 0.002 * k
                h = P.crane.rayon((0.4, y, zz), (-1, 0, 0))
                if h:
                    pts.append(h[0] + h[1] * (0.0015 + 0.0062 * math.sin(math.pi * (0.15 + 0.75 * k))))
            if len(pts) < 5:
                continue
            r = g.uniform(0.0007, 0.0013)
            o = U.tube("poil", np.array(pts), lambda t, r=r: r * (1 - 0.75 * t**2), 5, None, 0.05)
            v, f = U.lit(o)
            bpy.data.objects.remove(o)
            brins.append((v, f))
            mec.append(np.full(len(v), g.uniform(0.1, 1.0)))
    k = np.cumsum([0] + [len(v) for v, _ in brins])
    o = U.maillage("moustache", np.concatenate([v for v, _ in brins]), np.concatenate([t + d for (_, t), d in zip(brins, k)]), mat=M["cheveux"])
    A.attribut(o, "meche", np.concatenate(mec))
    y = np.linspace(-0.050, 0.050, 9)
    B, NB = [], []
    for dz, e in ((0.0125, 0.0008), (0.004, 0.0066), (-0.007, 0.0008)):
        ligne, nn = [], []
        for x in y:
            q = P.crane.rayon((0.4, x, z0 + dz * (1 - abs(x) / 0.075) - 0.013 * (abs(x) / 0.05) ** 2), (-1, 0, 0))
            ligne.append(q[0] + q[1] * e * (1 - (abs(x) / 0.056) ** 3))
            nn.append(q[1] + (0, 0, 0.9 * np.sign(dz) * (abs(dz) > 0.005)))
        B.append(ligne)
        NB.append(nn)
    P.met("moustache", [o], A.bas_nappe(np.array(B), A.unit(np.array(NB))), 0.005, poids=os_poids(tete=1), densite=1.7)


CLASSE = Classe("costaud", "canon", MORPHO, {"chemise": patron_chemise, "pantalon": patron_pantalon}, lambda: armes_vraies.matieres(matieres()), habille, armes_vraies.canon, 0x241813, peau=(0.94, 1.05, 1.18), clarte=1.7, bandes=[("sac", 1.318, 0.027, lambda x, y, z, bras: z > 0), ("tige_", 0.246, 0.025, lambda x, y, z, bras: z > 0)])
