"""Tireur : casquette à longue visière, queue de cheval, col montant, brassard clair, bottes hautes. Visage inventé."""

import math

import bpy
import numpy as np

import armes_vraies
import atours as A
import couture as K
import usine as U
from mannequin import AXES, BRAS, COTES, POIGNETS, Classe, arrondi, bretelle, botte, cadre, ceinture, dome, etui, os_poids, patron
from matieres import Penderie
from tripot.squelette import REPOS_MONDE

F = "female-young"
MORPHO = {
    f"macrodetails/universal-{F}-averagemuscle-averageweight": 0.45, f"macrodetails/universal-{F}-maxmuscle-minweight": 0.15, f"macrodetails/universal-{F}-averagemuscle-minweight": 0.40,
    f"macrodetails/caucasian-{F}": 0.5, f"macrodetails/asian-{F}": 0.25, f"macrodetails/african-{F}": 0.25,
    "head/head-oval": 0.4, "cheek/*cheek-bones-incr": 0.35, "eyes/*eye-scale-incr": 0.15, "chin/chin-width-decr": 0.2, "mouth/mouth-angles-up": 0.15,
    "neck/neck-scale-horiz-decr": 0.3, "neck/neck-scale-depth-decr": 0.3, "nose/nose-hump-incr": 0.15,
}
TAILLE_Z = 1.040


def pres_du_poignet(v):
    """Distance au poignet, le long de l'avant-bras."""
    return np.min([np.where(np.linalg.norm(v - at, axis=1) < 0.2, (v - at) @ ax, 9.0) for at, ax in zip(POIGNETS, AXES)], 0)


def patron_veste(c, niveau):
    """Veste courte : serrée à la ceinture et au poignet, ample au coude et sous le bras."""
    poses = [K.leve(78, 70, 15, 12), K.leve(58, 45, 8, 4), {}]
    zone = lambda v, w: ((w[:, BRAS].sum(1) > 0.5) | (v[:, 2] > 0.88)) & (v[:, 2] < 1.56)
    haut = lambda p: abs(p[1]) < 0.16 and p[2] > 1.3
    plans = [((0, 0, 0.978), (0, 0, -1), lambda p: abs(p[1]) < 0.24), ((-0.01, 0, 1.462), (0.30, 0, 1), haut)]
    plans += [(tuple(at + ax * 0.030), tuple(-ax), lambda p, at=at: np.linalg.norm(p - at) < 0.12) for at, ax in zip(POIGNETS, AXES)]
    large = lambda v, w: 0.009 + 0.006 * w[:, BRAS].sum(1) * np.clip((pres_du_poignet(v) - 0.045) / 0.05, 0, 1) - 0.004 * (pres_du_poignet(v) < 0.06)
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, large)
    r = c.pose(points=v, poids=w)
    b = w[:, BRAS].sum(1)
    long = pres_du_poignet(r)
    tenu = np.zeros(len(r))
    tenu[(b < 0.3) & (np.abs(r[:, 2] - TAILLE_Z) < 0.013)] = 1
    tenu[(b < 0.3) & (r[:, 2] + 0.3 * r[:, 0] > 1.446)] = 1
    tenu[(b > 0.5) & (long < long[b > 0.5].min() + 0.016)] = 1
    # De l'ampleur au coude, sous le bras et au-dessus de la ceinture ; presque rien aux épaules.
    coude = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"avantbras_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.45 + 0.55 * np.exp(-((coude / 0.13) ** 2)) + 0.35 * np.exp(-(((r[:, 2] - 1.12) / 0.07) ** 2)) * (b < 0.4)
    ample[(b < 0.3) & (r[:, 2] > 1.36)] = 0.15
    reglage = dict(ample=0.105, ample_carte=np.clip(ample, 0, 1), raide=22, plie=1.6, images=30, repos=14)
    return (v, f, w, f0, n0), poses, tenu, reglage


def patron_pantalon(c, niveau):
    """Pantalon rentré dans les bottes."""
    poses = [K.leve(50, 40, 38), K.leve(50, 40, 18), {}]
    zone = lambda v, w: (w[:, BRAS].sum(1) < 0.5) & (v[:, 2] < 1.09) & (v[:, 2] > 0.18)
    plans = [((0, 0, 1.066), (0, 0, 1), None), ((0, 0, 0.300), (0, 0, -1), None)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.002 + 0.006 * np.clip((v[:, 2] - 0.385) / 0.03, 0, 1))
    r = c.pose(points=v, poids=w)
    tenu = np.where((r[:, 2] > 1.020) | (r[:, 2] < 0.392), 1.0, 0.0)
    genou = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"tibia_{x}"].translation), axis=1) for x in "gd"], 0)
    aine = np.exp(-(((r[:, 2] - 0.86) / 0.07) ** 2))
    ample = 0.40 + 0.60 * np.exp(-((genou / 0.13) ** 2)) + 0.35 * aine
    reglage = dict(ample=0.085, ample_carte=np.clip(ample, 0, 1), raide=25, plie=2.0, images=30, repos=14)
    return (v, f, w, f0, n0), poses, tenu, reglage


def matieres():
    M = Penderie("young_caucasian_female2/young_lightskinned_female_diffuse2.png", cheveux=(0x4A2F20, 0x70492F))
    M.tissu("veste", 0x34465A, 0x667A8F, 0x121923)
    M.tissu("sombre", 0x2A303A, 0x5B6675, 0x12161D, 0.90)
    M.tissu("clair", 0xDDD3BC, 0xF6F1E4, 0x8E826C, 0.88, 900.0, 0.4)
    return M


INCL = math.radians(14)  # la casquette, un peu relevée devant
CASQUE = np.array([-0.010, 0.0, 1.648])
CH, CV = np.array([math.cos(INCL), 0, math.sin(INCL)]), np.array([-math.sin(INCL), 0, math.cos(INCL)])
NOEUD = np.array([-0.118, 0.0, 1.600])


def habille(P, M, dit):
    P.mains(({2: (30, 42, 22), 3: (62, 74, 42), 4: (66, 76, 44), 5: (70, 74, 44)}, (18, 26, 22)), ({2: (22, 26, 14), 3: (27, 31, 17), 4: (31, 34, 19), 5: (35, 36, 20)}, (8, 14, 12)))
    P.tete(lambda v: ((v - CASQUE) @ CV > 0.016) | (v[:, 2] < 1.432))
    P.gants()
    objs, bas = P.haut()
    P.met("veste", [*objs, *poitrine(P, M)], bas, 0.019)
    objs, bas = P.bas()
    P.met("pantalon", objs, bas, 0.021, densite=0.85)
    dit("vêtements")
    soulier = P.c.ajuste("clothes/shoes04")
    poids = P.c.nos_poids(soulier[4])
    vs = P.c.pose(points=soulier[0], poids=poids)
    for s, sg in COTES:
        botte(P, M, s, sg, (*soulier[:4], poids), vs, P.corps)
    p, n = ceinture(P, M, [P.buste, P.pant], TAILLE_Z)
    for q, x in enumerate(((52, 0.066, 0.112, 0.030), (82, 0.066, 0.112, 0.030), (-128, 0.092, 0.100, 0.036))):
        etui(P, M, q, p, n, *x)
    bretelle(P, M, P.buste)
    col(P, M)
    poignets(P, M)
    brassard(P, M)
    casquette(P, M, P.crane)
    cheveux(P, M, P.crane)
    P.dessous = {"veste": ["brassard", "ceinture", "col", "poignet_g", "poignet_d"], "pantalon": ["veste", "tige_g", "tige_d"], "tete": ["calotte", "col"], "brassard": ["bande"]}
    dit("cuirs, coiffe et cheveux")


def poitrine(P, M):
    """Ce qui est cousu sur la veste : épaulière, poche, fermeture."""
    # Épaulière de cuir piquée, là où la crosse s'appuie ; poche de poitrine de l'autre côté.
    P_, N = A.pose_sur(P.fin, (0.10, -0.098, 1.335), (0, 1, 0.25), 0.095, 0.120, 44, 36)
    u = np.linspace(-1, 1, P_.shape[1])[None]
    h = np.linspace(-1, 1, P_.shape[0])[:, None]
    los = np.abs(np.sin((u * 2.4 + h * 3.0) * math.pi / 2)) * np.abs(np.sin((u * 2.4 - h * 3.0) * math.pi / 2))
    bord = np.clip((1 - np.maximum(np.abs(u), np.abs(h))) / 0.06, 0, 1) ** 0.5
    H = bord * (0.0020 + 0.0036 * los**0.5)
    epaule = [A.nappe("epauliere", P_ + N * H[..., None], M["cuir"], sens=1)]
    S = P_ + N * (H + 0.0002)[..., None]
    tour = cadre(P_, 3)
    epaule.append(A.points_de_couture("epauliere_fil", tour(S), tour(N), M["fil_cuir"], ferme=True))
    poches = A.poche("poche", P.fin, (0.10, 0.092, 1.255), (0, 1, 0), 0.092, 0.105, M["veste"], M["fil_sombre"])
    # Fermeture éclair de biais.
    z = np.linspace(0.982, 1.468, 90)
    y = np.interp(z, [0.98, 1.20, 1.47], [0.030, 0.012, -0.002])
    q = [P.buste.rayon((0.5, yy, zz), (-1, 0, 0)) for yy, zz in zip(y, z)]
    L = A.doux(np.array([x[0] for x in q]), 2.5, False)
    Nz = A.doux(np.array([x[1] for x in q]), 6, False)
    ruban, _ = A.ruban("fermeture", L, Nz, 0.040, 0.0030, M["veste"], bas=8, fil=M["fil_sombre"])
    gorge, _ = A.ruban("fermeture_bande", L + A.unit(Nz) * 0.0022, Nz, 0.0125, 0.0014, M["maille"], bas=8)
    Ld, _ = A.reechantillonne(L, int(U.longueurs(L)[-1] / 0.0030))
    td, wd, nd = A.cadre_courbe(Ld, np.stack([np.interp(np.linspace(0, 1, len(Ld)), np.linspace(0, 1, len(Nz)), Nz[:, k]) for k in range(3)], 1), False)
    dent = A.boite("dent", np.eye(4), 0.0034, 0.0017, 0.0018, M["laiton"], 0.0004, 1)
    sg = np.where(np.arange(len(Ld)) % 2 == 0, 1, -1)[:, None]
    dents = U.disperse("dents", dent, [U.repere(p, x, m) for p, x, m in zip(Ld + nd * 0.0042 + wd * sg * 0.0011, wd, nd)], M["laiton"])
    kz = -7
    curseur = [A.boite("curseur", U.repere(Ld[kz] + nd[kz] * 0.0062, td[kz], nd[kz]), 0.013, 0.0095, 0.0045, M["laiton"], 0.0015, 3), A.boite("tirette", U.repere(Ld[kz] + nd[kz] * 0.0085 - td[kz] * 0.018, td[kz], nd[kz]), 0.024, 0.0055, 0.0018, M["laiton"], 0.0008, 2), A.anneau("anneau", Ld[kz] + nd[kz] * 0.0085 - td[kz] * 0.006, nd[kz], 0.0032, 0.0008, M["laiton"], 16, 6)]
    return [*epaule, *poches, *ruban, *gorge, dents, *curseur]


def col(P, M):
    """Col montant, ouvert devant, doublé ; dessous, un maillot de maille sombre."""
    corps = P.corps
    n, ouv = 120, 0.20
    Z = np.linspace(0, 1, 16)
    ext, nor = [], []
    for k in Z:
        at = np.array([-0.022 + 0.018 * k, 0, 1.448 + 0.074 * k])
        d1, d2 = A.unit(np.array([1, 0, -0.24])), np.array([0, 1.0, 0])
        th = np.linspace(ouv, U.TAU - ouv, n)
        p = A.tour_de([corps], at, d1, d2, n, ouv, U.TAU - ouv, flou=3, loin=0.11)
        r = np.linalg.norm(p - at, axis=1)
        r = np.minimum(r, 0.078)
        d_ = np.cos(th)[:, None] * d1 + np.sin(th)[:, None] * d2
        coin = 0.020 * (np.clip(1 - np.minimum(th - ouv, U.TAU - ouv - th) / 0.22, 0, 1) ** 2) * k
        q = at + d_ * (r + 0.013 + 0.007 * k + 0.0012 * np.sin(th * 9 + 3 * k) * k)[:, None] - np.array([0, 0, 1.0]) * coin[:, None]
        ext.append(q)
        nor.append(d_)
    ext, nor = np.array(ext), np.array(nor)
    e = 0.0045
    dedans = ext - nor * e
    haut = [ext[-1] + (0, 0, 0.0018) - nor[-1] * e * k for k in (0.2, 0.5, 0.8)]
    R = np.concatenate([ext, np.array(haut), dedans[::-1]])
    objs = [A.nappe("col", R, M["veste"])]
    for i in (1, -2):
        j = 3 if i > 0 else n - 4
        objs.append(A.points_de_couture("col_fil", ext[2:, j] + nor[2:, j] * 0.0002, nor[2:, j], M["fil_sombre"]))
    objs.append(A.points_de_couture("col_fil_haut", ext[-3, 3:-3] + nor[-3, 3:-3] * 0.0002, nor[-3, 3:-3], M["fil_sombre"]))
    kj = np.linspace(0, n - 1, 15).astype(int)
    Rb = np.stack([ext[0], ext[8], ext[-1] + (0, 0, 0.001), dedans[-1], dedans[8] - nor[8] * 0.003, dedans[0] - nor[0] * 0.003])[:, kj]
    Nb = np.stack([nor[0], nor[8], nor[-1] + (0, 0, 0.8), -nor[-1] + (0, 0, 0.8), -nor[8], -nor[0]])[:, kj]
    b = A.bas_nappe(Rb, Nb)
    P.met("col", objs, b, 0.006, poids=os_poids(torse=0.45, cou=0.55))
    # Sous le col, un maillot de maille sombre, collé au cou.
    at = np.array([-0.014, 0, 1.462])
    p = A.tour_de([corps], at, A.unit(np.array([1, 0, -0.42])), (0, 1, 0), 90, flou=3, loin=0.10)
    nn = A.unit(p - at)
    rg = [p + nn * 0.0015 + (0, 0, 0.016), p + nn * 0.0050 + (0, 0, 0.017), p + nn * 0.0058 + (0, 0, 0.010), p + nn * 0.0070 - (0, 0, 0.012), p + nn * 0.020 - (0, 0, 0.040)]
    kj = np.linspace(0, 90, 13).astype(int)[:-1]
    P.met("maillot", [A.nappe("maillot", np.array(rg), M["maille"], ferme=True)], A.bas_nappe(np.array([rg[0], rg[2], rg[4]])[:, kj], np.stack([nn + (0, 0, 0.8), nn, nn + (0, 0, 0.5)])[:, kj], ferme=True), 0.005, poids=os_poids(cou=0.6, torse=0.4), densite=0.7, crans="hm")


def poignets(P, M):
    corps, veste = P.corps, P.veste
    for s, sg in (("g", 1), ("d", -1)):
        m = np.array(REPOS_MONDE[f"main_{s}"])
        ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1]
        at = m[:3, 3]
        objs, b, peau_ = A.manchon("poignet", [corps, veste], at, ax, xx, yy, -0.004, 0.082, 0.0042, M["cuir"], M["fil_cuir"], loin=0.09)
        q = peau_(0.046)
        nn = A.unit(q - at - ax * 0.046)
        o2, _ = A.ruban("patte", q, nn, 0.019, 0.0028, M["cuir_noir"], ferme=True, bas=12, fil=M["fil_cuir"], marge=0.0028)
        k = 80
        mm = U.repere(q[k] + nn[k] * 0.0046, np.roll(q, -1, 0)[k] - q[k], nn[k])
        X, Z_ = mm[:3, 0], np.cross(mm[:3, 2], mm[:3, 0])
        o3 = U.tube("boucle_poignet", np.array([mm[:3, 3] + X * x + Z_ * y for x, y in arrondi(np.array([(-0.008, -0.013), (0.008, -0.013), (0.008, 0.013), (-0.008, 0.013)]), 0.004)]), 0.0018, 8, M["laiton"], 0.05, ferme=True)
        P.met(f"poignet_{s}", [objs, o2, o3], b, 0.009, poids=os_poids(**{f"avantbras_{s}": 0.8, f"main_{s}": 0.2}))


def brassard(P, M):
    """Large et clair ; au milieu, la bande à la couleur du joueur."""
    veste = P.veste
    m = np.array(REPOS_MONDE["bras_g"])
    ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1]
    at = m[:3, 3] - ax * 0.128
    objs, b, peau_ = A.manchon("brassard", [veste], at, ax, xx, yy, -0.041, 0.041, 0.0026, M["clair"], M["fil"], jeu=0.002, loin=0.12, seg=16)
    P.met("brassard", objs, b, 0.009, surface=veste)
    p = peau_(0.0)
    objs, b = A.ruban("bande", p, A.unit(p - at), 0.030, 0.0014, M["teinte"], ferme=True, bas=16, fil=M["fil"], marge=0.0025)
    P.met("bande", objs, b, 0.004, surface=veste, teinte=1.0)


def casquette(a, M, crane):
    n = 180
    th, ring, S, R, N = dome(crane, CASQUE, CH, CV, 0.096)
    # Six panneaux : une couture en creux, bombée de part et d'autre, et l'étoffe un peu molle.
    ph = (th + math.radians(30)) % math.radians(60)
    dist = np.minimum(ph, math.radians(60) - ph)
    P = R.copy()
    for i, s in enumerate(S):
        rr = np.linalg.norm(R[i] - CASQUE - CV * ((R[i] - CASQUE) @ CV)[:, None], axis=1)
        d = dist * rr
        P[i] += N[i] * (-0.0020 * np.exp(-((d / 0.0016) ** 2)) + 0.0009 * np.exp(-(((d - 0.005) / 0.003) ** 2)) + 0.0011 * np.sin(th * 7 + s * 9) * s * (1 - s) * 2)[:, None]
    o = A.nappe("calotte", P, M["veste"], ferme=True)
    objs = [o]
    for q in range(6):
        t0 = math.radians(30 + 60 * q)
        for c_ in (1, -1):
            L, NL = [], []
            for i, s in enumerate(S[:-4]):
                rr = max(0.02, np.linalg.norm(R[i, 0] - CASQUE - CV * ((R[i, 0] - CASQUE) @ CV)))
                x = ((t0 + c_ * 0.0052 / rr) / U.TAU * n) % n
                j, k = int(x) % n, x - int(x)
                L.append(P[i, j] * (1 - k) + P[i, (j + 1) % n] * k)
                NL.append(N[i, j])
            objs.append(A.points_de_couture("casquette_fil", np.array(L) + np.array(NL) * 0.0002, np.array(NL), M["fil_sombre"]))
        t1 = math.radians(60 * q)
        j = int(t1 / U.TAU * n) % n
        objs.append(A.anneau("oeillet", P[36, j] + N[36, j] * 0.0004, N[36, j], 0.0034, 0.0012, M["fil_sombre"], 18, 8))
    b_ = U.tour("bouton", U.profil([(0, 0.0065), (0.005, 0.0060, 0.003), (0.0085, 0.0022, 0.002), (0.0086, -0.002)], 0.0005), 28, M["veste"], sens=-1)
    objs.append(U.disperse("bouton", b_, [U.repere(P[-1].mean(0), CH, CV)], M["veste"]))
    ki, kj = [0, 14, 28, 40, 50, 59], np.linspace(0, n, 19).astype(int)[:-1]
    b = A.bas_nappe(R[ki][:, kj] + N[ki][:, kj] * 0.0006, N[ki][:, kj], ferme=True)
    # Le dôme se met à plat en rosace, sans étirer le sommet.
    k = len(kj) + 1
    rho = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R[ki][::-1], axis=0), axis=2).mean(1))])[::-1]
    t_ = np.linspace(0, U.TAU, k)
    b["uv"] = np.stack([rho[:, None] * np.cos(t_), rho[:, None] * np.sin(t_)], -1).reshape(-1, 2) + rho[0]
    a.met("calotte", objs, b, 0.006, poids=os_poids(tete=1), densite=0.9)
    # Bandeau à la couleur du joueur.
    base = R[3] + N[3] * 0.0006
    objs, b = A.ruban("bandeau", base, N[3], 0.020, 0.0016, M["teinte"], ferme=True, bas=18, fil=M["fil"], marge=0.0025)
    a.met("bandeau", objs, b, 0.004, poids=os_poids(tete=1), teinte=1.0)

    # Visière : longue, creusée, piquée de huit lignes.
    m, q = 97, 40
    A0 = math.radians(66)
    t = np.linspace(-A0, A0, m)
    inner = np.stack([np.interp(t, np.concatenate([th - U.TAU, th]), np.concatenate([base[:, c]] * 2)) for c in range(3)], 1)
    loc = np.stack([(inner - CASQUE) @ CH, inner[:, 1], (inner - CASQUE) @ CV], 1)
    ym, av = np.abs(loc[:, 1]).max(), loc[:, 0].max()
    yy = np.sin(t / A0 * math.pi / 2)
    out = np.stack([av + 0.092 * (1 - np.abs(yy) ** 2.7) ** (1 / 1.35) + (loc[:, 0] - av) * np.abs(yy) ** 3, yy * (ym + 0.006 * (1 - yy**4)), 0 * t], 1)

    def visiere(v, dessus):
        p = loc * (1 - v) + out * v
        z = loc[:, 2] * (1 - v) + 0.0 * v - 0.010 - 0.020 * v - 4.6 * p[:, 1] ** 2 * (0.35 + 0.65 * v) + 0.004 * (1 - v)
        q_ = CASQUE + CH * p[:, :1] + np.array([0, 1.0, 0]) * p[:, 1:2] + CV * z[:, None]
        return q_ + CV * dessus

    Vv = np.linspace(-0.04, 1, q)
    piqure = lambda v: 0.0007 * (1 - np.exp(-(((v * 8.5) % 1 - 0.5) / 0.09) ** 2))
    ep = lambda v: 0.0021 * np.clip((1 - v) / 0.03, 0, 1) ** 0.5
    dessus = [visiere(v, ep(v) + piqure(v)) for v in Vv]
    dessous = [visiere(v, -ep(v) - piqure(v)) for v in Vv[::-1]]
    objs = [A.nappe("visiere", np.array(dessus + dessous), M["sombre"], sens=1)]
    for x in range(8):
        v = (x + 0.5) / 8.5
        if v < 0.97:
            objs.append(A.points_de_couture("visiere_fil", visiere(v, ep(v) + 0.0002)[3:-3], CV, M["fil_sombre"]))
    kj = np.linspace(0, m - 1, 17).astype(int)
    vb = [-0.03, 0.5, 1.0]
    # L'épaisseur se compte à travers l'étoffe : sur les côtés, la visière tombe presque droit.
    milieu = np.array([visiere(v, 0) for v in np.linspace(-0.04, 1, 24)])
    trav = A.unit(np.cross(np.gradient(milieu, axis=0), np.gradient(milieu, axis=1)))
    trav = trav if (trav @ CV).sum() > 0 else -trav
    pose = lambda v, e: (visiere(v, 0) + trav[int(round((v + 0.04) / 1.04 * 23))] * e)[kj]
    Nb = np.array([np.repeat((CV * 1.0 + CH * x)[None], len(kj), 0) for x in (0, 0, 0.9)] + [np.repeat((-CV + CH * x)[None], len(kj), 0) for x in (0.9, 0, 0)])
    Rb = np.array([pose(v, ep(v) + 0.0012) for v in vb] + [pose(v, -ep(v) - 0.0022) for v in (1.0, 0.5, -0.03)])
    Rb = np.delete(Rb, 3, 0)
    Nb = np.delete(Nb, 3, 0)
    b = A.bas_nappe(Rb, A.unit(Nb))
    a.met("visiere", objs, b, 0.009, poids=os_poids(tete=1))


def cheveux(a, M, crane):
    g = np.random.default_rng(5)
    ct = np.array([-0.010, 0, 1.628])

    def coule(p, q, n, haut):
        """Une mèche plaquée : de p à q en suivant le crâne, à la hauteur `haut`."""
        t = np.linspace(0, 1, n)[:, None]
        l = p * (1 - t) + q * t
        out = []
        for i, x in enumerate(l):
            d = A.unit(x - ct)
            h = crane.rayon(ct + d * 0.25, -d, 0.25)
            r = ((h[0] - ct) @ d if h else np.linalg.norm(x - ct)) + haut * math.sin(math.pi * min(1, 0.12 + 0.88 * t[i, 0]) * 0.5) * (1 if t[i, 0] < 0.85 else 1)
            out.append(ct + d * max(r, 0.0))
        out = np.array(out)
        # La fin rejoint le nœud, un peu à l'écart de la tête.
        k = np.clip((t - 0.72) / 0.28, 0, 1) ** 1.5
        return out * (1 - k) + (q * np.ones_like(out)) * k

    # Naissance des cheveux : de la tempe à la nuque, en passant derrière l'oreille.
    naissance = np.array([(0.066, 0.066, 1.655), (0.050, 0.074, 1.634), (0.032, 0.078, 1.624), (0.010, 0.079, 1.630), (-0.012, 0.078, 1.620), (-0.030, 0.074, 1.590), (-0.046, 0.066, 1.560), (-0.062, 0.050, 1.538), (-0.074, 0.028, 1.526), (-0.078, 0.0, 1.523)])
    N_ = lambda x, s: np.array([np.interp(x, np.linspace(0, 1, len(naissance)), naissance[:, c]) for c in range(3)]) * (1, s, 1)
    brins, mec = [], []

    def brin(c, r, seg=6):
        o = U.tube("meche", c, r, seg, None, 0.05)
        v, t = U.lit(o)
        bpy.data.objects.remove(o)
        brins.append((v, t))
        mec.append(np.full(len(v), g.uniform(0.1, 1.0)))

    for s in (1, -1):
        for k in range(420):
            x = g.uniform(0, 1)
            racine = N_(x, s)
            # Vers le haut, sous le bord de la casquette, il y a des racines aussi.
            racine = racine + np.array([-0.004, 0, 0.030]) * g.uniform(0, 1) ** 1.5 * (1 if x < 0.75 else 0.8)
            fin = NOEUD + np.array([0, g.normal(0, 0.006) + 0.006 * s, g.normal(0, 0.007)])
            c = coule(racine, fin, 18, g.uniform(0.0020, 0.0085))
            c += (np.sin(np.linspace(0, 9, 18) + g.uniform(0, 6)) * 0.0006)[:, None] * g.normal(size=3)
            r = g.uniform(0.0008, 0.0016)
            brin(c, lambda t, r=r: r * (0.25 + 0.75 * math.sin(math.pi * min(1, 0.08 + t * 0.92)) ** 0.5))
    axe = np.array([(-0.106, 0, 1.599), (-0.134, 0, 1.603), (-0.158, 0, 1.584), (-0.170, 0.002, 1.540), (-0.174, 0.005, 1.475), (-0.170, 0.007, 1.405), (-0.163, 0.005, 1.345), (-0.158, 0.003, 1.300)])
    fin_axe, long = A.reechantillonne(axe, 60)
    fin_axe = A.doux(fin_axe, 3, False)
    tt = np.linspace(0, 1, 60)
    T = A.cadre_courbe(fin_axe, np.array([0, 1.0, 0]), False)[0]
    Y = np.repeat(np.array([[0, 1.0, 0]]), 60, 0)
    X = A.unit(np.cross(T, Y))
    rayon = lambda t: np.interp(t, [0, 0.10, 0.35, 0.65, 0.90, 1.0], [0.0095, 0.0125, 0.0215, 0.0205, 0.0150, 0.0100])
    # Des mèches fines, presque parallèles : elles tombent, elles ne tournent pas.
    for k in range(1100):
        ang, rho = g.uniform(0, U.TAU), math.sqrt(g.uniform(0.02, 1))
        bout = 1 - 0.30 * g.uniform(0, 1) ** 1.6
        t = np.linspace(0, bout, 26)
        a_ = ang + 0.16 * t * g.normal(0, 1) + 0.05 * np.sin(t * 5 + ang)
        rr = rayon(t) * rho * (1 + 0.04 * np.sin(t * 5 + k))
        c = np.stack([np.interp(t, tt, fin_axe[:, i]) for i in range(3)], 1)
        xx = np.stack([np.interp(t, tt, X[:, i]) for i in range(3)], 1)
        c = c + xx * (np.cos(a_) * rr)[:, None] + np.array([0, 1.0, 0]) * (np.sin(a_) * rr * 0.82)[:, None]
        r = g.uniform(0.0006, 0.0013)
        brin(c, lambda t, r=r: r * (0.35 + 0.65 * math.sin(math.pi * min(1, 0.15 + t * 0.85)) ** 0.6))
    k = np.cumsum([0] + [len(v) for v, _ in brins])
    o = U.maillage("cheveux", np.concatenate([v for v, _ in brins]), np.concatenate([t + d for (_, t), d in zip(brins, k)]), mat=M["cheveux"])
    A.attribut(o, "meche", np.concatenate(mec))
    # Légers : deux nappes sur les côtés, et la queue.
    haut_, bas_ = 0.0070, []
    for s in (1, -1):
        rangs = np.array([coule(N_(x, s) - np.array([0.002, 0, 0.004]) * (0 if x < 0.02 else 1), NOEUD + np.array([-0.002, 0.005 * s, (0.5 - x) * 0.010]), 7, haut_) for x in np.linspace(0, 1, 8)])
        rangs[:, 0] = np.array([crane.pres(p)[0] for p in rangs[:, 0]])
        sommet = np.array([coule(N_(x, s) + np.array([-0.010, 0, 0.040]), NOEUD + np.array([-0.002, 0.004 * s, 0.010]), 7, haut_) for x in (0.0,)])
        R = np.concatenate([sommet, rangs])
        b = A.bas_nappe(R, A.unit(R - ct))
        a.met(f"cheveux_{'g' if s > 0 else 'd'}", [o], b, 0.007, poids=os_poids(tete=1), relief=0.5)
    i = np.linspace(0, 59, 9).astype(int)
    q = np.linspace(0, U.TAU, 9)[:-1]
    r = rayon(tt[i])
    r[-1] = 0.007
    P = fin_axe[i][:, None] + X[i][:, None] * (np.cos(q)[None, :, None] * r[:, None, None]) + Y[i][:, None] * (np.sin(q)[None, :, None] * r[:, None, None] * 0.82)
    b = A.bas_nappe(P, A.unit(P - fin_axe[i][:, None]), ferme=True)
    t = np.clip(np.linalg.norm(b["pos"] - NOEUD, axis=1) / 0.12, 0, 1)[:, None]
    b["w"] = os_poids(tete=1)[None] * (1 - 0.45 * t) + os_poids(sac=1)[None] * 0.45 * t
    a.met("queue", [o], b, 0.012, densite=1.5, relief=0.35)
    o, b = A.anneau("noeud", NOEUD + np.array([-0.010, 0, 0.001]), T[2], 0.0115, 0.0050, M["teinte"], 32, 12, bas=(9, 5))
    a.met("elastique", [o], b, 0.003, poids=os_poids(tete=1), teinte=1.0, crans="hm")


CLASSE = Classe("tireur", "fusil", MORPHO, {"veste": patron_veste, "pantalon": patron_pantalon}, matieres, habille, lambda M: armes_vraies.fusil(armes_vraies.matieres(M)), 0x2A1A12, clarte=1.75, bandes=[("veste", 1.235, 0.030, lambda x, y, z, bras: (x < 0.0) & (bras < 0.5)), ("tige_", 0.300, 0.026, lambda x, y, z, bras: z > 0)])
