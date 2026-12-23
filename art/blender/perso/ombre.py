"""Ombre : capuche, courte cape qui tombe en vrais plis, masque de toile, bandes aux mollets, écharpe qui traîne. Dos libre. Matraque souple."""

import math

import bpy
import numpy as np

import armes_vraies
import atours as A
import couture as K
import usine as U
from mannequin import AXES, BRAS, COTES, POIGNETS, Classe, botte, ceinture, dome, dome_bas, etui, fige, os_poids, patron
from matieres import Penderie
from technicien import foulard
from tireur import pres_du_poignet
from tripot.squelette import NOMS, RANG, REPOS_MONDE

J = "male-young"
MORPHO = {
    f"macrodetails/universal-{J}-averagemuscle-minweight": 0.55, f"macrodetails/universal-{J}-maxmuscle-minweight": 0.45,
    f"macrodetails/asian-{J}": 0.6, f"macrodetails/caucasian-{J}": 0.4, "head/head-fat-decr": 0.4,
}
TAILLE_Z = 1.035
BASE = np.array([-0.020, 0, 0.025])  # ce que la pose ajoute au tronc


def patron_tunique(c, niveau):
    """Tunique près du corps, manches prises dans des bandes."""
    poses = [K.leve(78, 70, 15, 12), K.leve(58, 45, 8, 4), {}]
    zone = lambda v, w: ((w[:, BRAS].sum(1) > 0.5) | (v[:, 2] > 0.80)) & (v[:, 2] < 1.56)
    haut = lambda p: abs(p[1]) < 0.16 and p[2] > 1.3
    plans = [((0, 0, 0.895), (0, 0, -1), lambda p: abs(p[1]) < 0.26), ((-0.01, 0, 1.455), (0.30, 0, 1), haut)]
    plans += [(tuple(at + ax * 0.030), tuple(-ax), lambda p, at=at: np.linalg.norm(p - at) < 0.13) for at, ax in zip(POIGNETS, AXES)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.008 + 0.005 * w[:, BRAS].sum(1) * np.clip((pres_du_poignet(v) - 0.10) / 0.05, 0, 1) + 0.012 * np.clip((0.99 - v[:, 2]) / 0.08, 0, 1) * (w[:, BRAS].sum(1) < 0.3))
    r = c.pose(points=v, poids=w)
    b = w[:, BRAS].sum(1)
    long = pres_du_poignet(r)
    tenu = np.zeros(len(r))
    tenu[(b < 0.3) & (np.abs(r[:, 2] - TAILLE_Z) < 0.016)] = 1
    tenu[(b < 0.3) & (r[:, 2] + 0.3 * r[:, 0] > 1.440)] = 1
    tenu[(b > 0.5) & (long < long[b > 0.5].min() + 0.075)] = 1
    coude = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"avantbras_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.45 + 0.6 * np.exp(-((coude / 0.13) ** 2)) + 0.35 * np.exp(-(((r[:, 2] - 1.12) / 0.07) ** 2)) * (b < 0.4) + 0.5 * (r[:, 2] < 1.0) * (b < 0.3)
    ample[(b < 0.3) & (r[:, 2] > 1.36)] = 0.15
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.105, ample_carte=np.clip(ample, 0, 1), raide=20, plie=1.4, images=30, repos=14)


def patron_pantalon(c, niveau):
    """Pantalon souple, pris au mollet dans des bandes."""
    poses = [K.leve(50, 40, 40), K.leve(50, 40, 18), {}]
    zone = lambda v, w: (w[:, BRAS].sum(1) < 0.5) & (v[:, 2] < 1.09) & (v[:, 2] > 0.08)
    plans = [((0, 0, 1.066), (0, 0, 1), None), ((0, 0, 0.200), (0, 0, -1), None)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.003 + 0.011 * np.clip((v[:, 2] - 0.380) / 0.06, 0, 1))
    r = c.pose(points=v, poids=w)
    tenu = np.where((r[:, 2] > 1.020) | (r[:, 2] < 0.375), 1.0, 0.0)
    genou = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"tibia_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.55 + 0.5 * np.exp(-((genou / 0.13) ** 2)) + 0.5 * np.exp(-(((r[:, 2] - 0.43) / 0.05) ** 2))
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.105, ample_carte=np.clip(ample, 0, 1), raide=20, plie=1.4, images=30, repos=14)


def libre(P, f, niveau):
    """Une surface posée dans la pose de repos, qui ne suit aucun membre : elle tombe toute seule."""
    _, f1, a = K.divise(P, f, P, niveau - 1) if niveau > 1 else (P, f, P)
    w = np.zeros((len(a), len(NOMS)))
    w[:, RANG["torse"]] = 1
    return a - BASE, f1, w, [list(map(int, x)) for x in f], len(P)


def patron_cape(c, niveau):
    """Un cercle d'étoffe percé, lâché sur les épaules : les plis sont ceux de la chute. Le bord est coupé en pointes."""
    n, k = 72, 15
    t = np.linspace(0, U.TAU, n, endpoint=False)
    R = []
    for i in range(k):
        u = i / (k - 1)
        # Plus long devant et derrière, échancré sur les bras ; un feston en pointes.
        long = 0.285 + 0.030 * np.cos(2 * t) + 0.020 * np.abs(np.sin(t * 3.5)) ** 0.7
        r = 0.074 + u * long
        z = 1.492 - 0.012 * np.cos(t) - 0.30 * np.maximum(0, r - 0.10) ** 1.5
        R.append(np.stack([-0.016 + r * np.cos(t) * 0.94, r * np.sin(t), z + 0.018 * np.sin(6 * t) * u], 1))
    P = np.array(R)
    f, _, _ = U.grille(k, n, True)
    v, f1, w, f0, n0 = libre(P.reshape(-1, 3), f[:, ::-1], niveau + 1)
    r = v + BASE
    d = np.hypot(r[:, 0] + 0.016, r[:, 1])
    tenu = np.where(d < 0.088, 1.0, 0.0)
    return (v, f1, w, f0, n0), [{}, {}], tenu, dict(ample=0.03, raide=16, plie=0.8, images=42, repos=10, masse=0.4, ecart=0.006, frotte=20)


def patron_capuche(c, niveau):
    """La capuche : un volume plus grand que la tête, tenu au bord et au cou, qui s'affaisse."""
    n, k = 40, 22
    a = np.linspace(-1, 1, n)
    R = []
    for i in range(k):
        u = i / (k - 1)
        # De l'ouverture (u = 0) à la nuque : des arches de plus en plus basses, puis une pointe qui retombe.
        x = 0.118 - 0.250 * u - 0.030 * u**6
        larg = 0.108 * math.sqrt(max(0.0, 1 - (max(0, u - 0.30) / 0.72) ** 2.6)) * (0.93 + 0.07 * min(1, u * 4))
        haut = 1.772 - 0.018 * (1 - u) - 0.115 * u**3.2
        pied = 1.455 + 0.012 * u
        ang = a * math.pi * 0.5
        y = larg * np.sign(a) * np.abs(np.sin(ang)) ** 0.72
        z = pied + (haut - pied) * np.abs(np.cos(ang)) ** 0.62
        # Le bas de l'arche rentre vers le cou.
        y = y * (0.62 + 0.38 * np.clip((z - 1.455) / 0.09, 0, 1))
        R.append(np.stack([x + 0.030 * np.clip((1.62 - z) / 0.16, 0, 1) * (1 - u) - 0.020 * np.clip((z - 1.70) / 0.08, 0, 1) * (1 - u), y, z], 1))
    P = np.array(R)
    f, _, _ = U.grille(k, n - 1, False)
    v, f1, w, f0, n0 = libre(P.reshape(-1, 3), f, niveau + 1)
    r = v + BASE
    tenu = np.where((r[:, 2] < 1.475), 1.0, 0.0)
    # Le bord garde sa forme : il porte un ourlet.
    bord = np.array([np.abs(r - p).sum(1) for p in P[0][:: 2]]).min(0)
    tenu = np.maximum(tenu, np.where(bord < 0.030, 0.75, 0.0))
    return (v, f1, w, f0, n0), [{}, {}], tenu, dict(ample=0.075, raide=18, plie=1.0, images=26, repos=8, masse=0.35, ecart=0.005, attache=2)


def matieres():
    M = Penderie("young_caucasian_male/young_lightskinned_male_diffuse.png", teint=0xE6BC98, hale=0.5, iris="brown", gants=(0x1C1D24, 0x2C2E38))
    M.tissu("veste", 0x272C3A, 0x545C70, 0x0C0E14, 0.94, 500.0, 0.9)
    M.tissu("sombre", 0x1E222C, 0x474D5C, 0x0A0B10, 0.94, 500.0, 0.9)
    M.tissu("cape", 0x2A2C36, 0x5A5E6C, 0x0C0D12, 0.96, 280.0, 1.1)
    M.tissu("doublure", 0x15161C, 0x2E313A, 0x08090C, 0.96, 280.0, 0.8)
    M.tissu("bande", 0x434754, 0x7C8290, 0x14161C, 0.94, 700.0, 0.6)
    M.tissu("foulard", 0x23252E, 0x4C505E, 0x0B0C10, 0.95, 500.0, 0.8)
    M.tissu("echarpe", 0x7E7A76, 0xA6A29C, 0x36332F, 0.94, 300.0, 1.0)
    M.simple("liege", 0x9A7048, 0x7A5432, 0.78, 0.0, 0xC8A078, 160.0, 0.6)
    return M


def habille(P, M, dit):
    P.mains(({2: (52, 66, 38), 3: (60, 72, 42), 4: (64, 74, 44), 5: (68, 72, 44)}, (22, 30, 26)), ({2: (14, 20, 12), 3: (20, 26, 14), 4: (25, 30, 16), 5: (30, 33, 18)}, (6, 12, 10)))
    P.tete(lambda v: (v[:, 2] < 1.450) | (v[:, 0] < -0.02) | (v[:, 2] > 1.700))
    P.gants(bord=0.55)
    objs, bas = P.haut("tunique", dos=False, ourlet=0.905)
    P.met("tunique", objs, bas, 0.012, densite=0.8)
    objs, bas = P.bas("pantalon", bottes=0.300, taille=0.950, genoux=None, poches=())
    P.met("pantalon", objs, bas, 0.012, densite=0.8)
    dit("vêtements")
    soulier = P.c.ajuste("clothes/shoes04")
    poids = P.c.nos_poids(soulier[4])
    vs = P.c.pose(points=soulier[0], poids=poids)
    for s, sg in COTES:
        botte(P, M, s, sg, (*soulier[:4], poids), vs, P.corps, haut=0.150, lacets=False, cuir="cuir_noir", fil="fil_sombre", droit=True, empeigne="cuir_noir")
        bandes(P, M, f"mollet_{s}", REPOS_MONDE[f"pied_{s}"], REPOS_MONDE[f"tibia_{s}"], [P.corps, P.pant], 0.036, 0.300, 9, os_poids(**{f"tibia_{s}": 1}), 0.115)
        m = REPOS_MONDE[f"main_{s}"]
        bandes(P, M, f"poignet_{s}", m, REPOS_MONDE[f"avantbras_{s}"], [P.corps, P.veste], 0.000, 0.105, 4, os_poids(**{f"avantbras_{s}": 0.95, f"main_{s}": 0.05}), 0.095)
    p, n = ceinture(P, M, [P.buste], TAILLE_Z, large=0.052, cuir="cuir_noir", fil="fil_sombre", metal="acier")
    etui(P, M, 0, p, n, -58, 0.070, 0.088, 0.030, cuir="cuir_noir", fil="fil_sombre", metal="acier")
    foulard(P, M, pointe=False)
    cagoule(P, M)
    cape(P, M)
    capuche(P, M)
    echarpe(P, M)
    dit("cape et capuche")


def bandes(P, M, nom, bas, haut, surfaces, h0, h1, tours, poids, loin):
    """Une longue bande enroulée : chaque tour recouvre le précédent, un peu de biais."""
    a, b = np.array(bas.translation), np.array(haut.translation)
    ax = A.unit(b - a)
    x = A.unit(np.array([1.0, 0, 0]) - ax * ax[0])
    y = np.cross(ax, x)
    n, k = 120, tours * 9
    th = np.linspace(0, U.TAU, n, endpoint=False)
    H = np.linspace(h0, h1, k)
    r = []
    for h in H:
        c = a + ax * h
        r.append(np.linalg.norm(A.tour_de(surfaces, c, x, y, n, flou=5, loin=loin) - c, axis=1))
    r = np.array(r)
    for _ in range(3):
        g = np.pad(r, ((1, 1), (0, 0)), mode="edge")
        r = np.maximum(r, (g[:-2] + 2 * r + g[2:]) / 4)
    D = np.cos(th)[:, None] * x + np.sin(th)[:, None] * y
    u = (H[:, None] - h0) / (h1 - h0) * tours + 0.42 * np.sin(th + 0.6)[None] + 0.10 * np.sin(2 * th)[None]
    f = u % 1
    e = 0.0062 + 0.0030 * (1 - f) ** 0.8 * np.clip(f / 0.06, 0, 1) + 0.0005 * np.sin(th * 23 + np.floor(u) * 2.1)
    S = a + ax * H[:, None, None] + D[None] * (r + e)[..., None]
    o = [A.nappe("bandes", np.concatenate([(S[0] - D * 0.004)[None], S, (S[-1] - D * 0.006)[None]]), M["bande"], ferme=True)]
    kj, ki = np.linspace(0, n, 11).astype(int)[:-1], np.linspace(0, k - 1, 4 if tours > 5 else 3).astype(int)
    B = (a + ax * H[:, None, None] + D[None] * (r + 0.0085)[..., None])[ki][:, kj]
    b_ = A.bas_nappe(B, np.repeat(D[kj][None], len(ki), 0), ferme=True)
    P.met(nom, o, b_, 0.009, poids=poids, densite=0.85, avance=0.006)


def leger_grille(P, nom, rangs, colonnes, ferme):
    """Une grille simulée, et ses points d'origine en rangées."""
    v, f, w, f0, n0 = P.tissu(nom)
    vl = K.lisse(v, f, 4)[:n0].reshape(rangs, colonnes, 3)
    nl = K.lisse(K.normales(K.lisse(v, f, 4), f), f, 3)[:n0].reshape(rangs, colonnes, 3)
    return v, f, vl, nl


def cagoule(P, M):
    """Sous la capuche, un bonnet de maille noire, jusqu'aux sourcils."""
    inc = math.radians(16)
    x, z = np.array([math.cos(inc), 0, math.sin(inc)]), np.array([-math.sin(inc), 0, math.cos(inc)])
    _, _, _, R, N = dome(P.crane, np.array([-0.010, 0, 1.628]), x, z, 0.110, marge=0.0045, droit=2.3, rond=2.05, garde=0.004)
    cotes = 0.0009 * np.sin(np.linspace(0, U.TAU, R.shape[1], endpoint=False) * 60)[None, :, None] * np.clip(1 - np.arange(len(R)) / 14, 0, 1)[:, None, None]
    G = np.concatenate([(R[0] - N[0] * 0.006)[None], R + N * cotes])
    P.met("bonnet", [A.nappe("bonnet", G, M["maille"], ferme=True)], dome_bas(R, N, np.array([0, 6, 18, 32, 46, 59]), 12), 0.006, poids=os_poids(tete=1), densite=0.6, avance=0.008)


def cape(P, M):
    v, f, B, N = leger_grille(P, "cape", 15, 72, True)
    # L'étoffe a deux faces : le dessus, et une doublure noire.
    v2, f2, _ = K.divise(v, f, np.zeros((len(v), 1)), 1)
    n = K.normales(v2, f2)
    if (n[:, 2]).sum() < 0:
        n, N = -n, -N
        f2 = [x[::-1] for x in f2]
    o = K.objet("cape", v2 + n * 0.0016, f2)
    d = np.hypot(v2[:, 0] + 0.016, v2[:, 1])
    o.data.materials.append(M["cape"])
    # L'ourlet, un peu plus épais.
    g = np.bincount(np.concatenate([np.asarray(x) for x in f2]), minlength=len(v2))
    A.attribut(o, "couture", np.zeros(len(v2)))
    dessous = K.objet("cape_envers", v2 - n * 0.0016, [x[::-1] for x in f2])
    A.attribut(dessous, "couture", np.zeros(len(v2)))
    dessous.data.materials.append(M["doublure"])
    dehors = B[-1]
    fil = [U.tube("ourlet", A.reechantillonne(v2[_bord(v2, f2, d)], 420, ferme=True)[0], 0.0030, 7, M["cape"], 0.05, ferme=True)]
    s = A.Surface(v2, f2, None)
    self_ = P
    self_.cape = s
    ki, kj = [0, 4, 9, 14], np.arange(0, 72, 3)
    b = A.bas_nappe(B[ki][:, kj] + N[ki][:, kj] * 0.002, N[ki][:, kj], ferme=True)
    p = b["pos"]
    t = np.clip((np.abs(p[:, 1]) - 0.115) / 0.10, 0, 1)
    w = os_poids(torse=1)[None] * (1 - 0.72 * t)[:, None]
    for c, sg in COTES:
        k = (p[:, 1] * sg > 0)[:, None]
        w = w + k * (os_poids(**{f"epaule_{c}": 0.30, f"bras_{c}": 0.42})[None] * t[:, None])
    b["w"] = w
    P.met("cape", [o, *fil], b, 0.020, avance=0.004)
    b2 = A.bas_nappe(B[ki][:, kj] - N[ki][:, kj] * 0.001, -N[ki][:, kj], ferme=True)
    b2["w"] = w.copy() if len(b2["pos"]) == len(p) else P.buste.poids(b2["pos"])
    P.met("cape_envers", [dessous], b2, 0.020, densite=0.35, avance=0.005)
    del g, dehors


def _bord(v, f, d):
    """Les points du bord extérieur, dans l'ordre."""
    from collections import Counter

    c = Counter(tuple(sorted((a, b))) for x in f for a, b in zip(x, np.roll(x, -1)))
    lien = {}
    for (a, b), k in c.items():
        if k == 1:
            lien.setdefault(a, []).append(b)
            lien.setdefault(b, []).append(a)
    debut = max(lien, key=lambda i: d[i])
    out, x = [debut], debut
    vus = {debut}
    while True:
        s = [y for y in lien[x] if y not in vus]
        if not s:
            return np.array(out)
        x = s[0]
        vus.add(x)
        out.append(x)


def capuche(P, M):
    v, f, B, N = leger_grille(P, "capuche", 22, 40, False)
    v2, f2, _ = K.divise(v, f, np.zeros((len(v), 1)), 1)
    n = K.normales(v2, f2)
    c0 = np.array([-0.02, 0, 1.60])
    if (n * (v2 - c0)).sum() < 0:
        n, N = -n, -N
        f2 = [x[::-1] for x in f2]
    o = K.objet("capuche", v2 + n * 0.0016, f2)
    A.attribut(o, "couture", np.exp(-((v2[:, 1] / 0.006) ** 2)) * (v2[:, 2] > 1.5))
    o.data.materials.append(M["cape"])
    d = K.objet("capuche_envers", v2 - n * 0.0016, [x[::-1] for x in f2])
    A.attribut(d, "couture", np.zeros(len(v2)))
    d.data.materials.append(M["doublure"])
    s = A.Surface(v2 + n * 0.0016, f2, None)
    # La couture du milieu, et un liseré à la couleur du joueur au bord.
    fils = []
    for y in (0.0045, -0.0045):
        L = []
        for a in np.linspace(0.15, math.pi * 0.98, 60):
            q = s.rayon(c0 + (0, y, 0.02) + np.array([math.cos(a), 0, math.sin(a)]) * 0.4, -np.array([math.cos(a), 0, math.sin(a)]), 0.4)
            if q and q[0][2] > 1.52:
                L.append(q)
        fils.append(A.points_de_couture("capuche_fil", np.array([q[0] + q[1] * 0.0002 for q in L]), np.array([q[1] for q in L]), M["fil_sombre"]))
    haut = lambda p: np.clip((p[:, 2] - 1.490) / 0.080, 0, 1)[:, None]
    w = lambda p: os_poids(torse=0.55, cou=0.45)[None] * (1 - haut(p)) + os_poids(tete=1)[None] * haut(p)
    ki, kj = [0, 3, 7, 11, 15, 18, 21], np.array([0, 3, 7, 12, 17, 22, 27, 32, 36, 39])
    b = A.bas_nappe(B[ki][:, kj] + N[ki][:, kj] * 0.002, N[ki][:, kj])
    b["w"] = w(b["pos"])
    P.met("capuche", [o, *fils], b, 0.018, avance=0.004)
    b = A.bas_nappe(B[ki][:, kj] - N[ki][:, kj] * 0.001, -N[ki][:, kj])
    b["w"] = w(b["pos"])
    P.met("capuche_envers", [d], b, 0.018, densite=0.5, avance=0.006)
    L, _ = A.reechantillonne(B[0], 120)
    NL = A.unit(np.stack([np.interp(np.linspace(0, 1, 120), np.linspace(0, 1, 40), N[0][:, k]) for k in range(3)], 1) + np.array([0.9, 0, 0]))
    objs, b = A.ruban("lisere", L - (0.002, 0, 0), NL, 0.020, 0.0040, M["echarpe"], bas=14, fil=M["fil_sombre"], bombe=0.0012, marge=0.004)
    b["w"] = w(b["pos"])
    P.met("lisere", objs, b, 0.006, teinte=1.0)
    # La pointe de la capuche retombe dans le dos.
    q = B[-1][20]
    t = np.linspace(0, 1, 22)
    axe = q + np.stack([0.030 - 0.080 * t - 0.012 * np.sin(t * 3), 0.006 * np.sin(t * 4), 0.020 * np.sin(t * 2.6) - 0.150 * t**1.6], 1)
    r = lambda t: 0.052 * (1 - t) ** 0.62 + 0.006
    g = U.tube("pointe", axe, r, 26, M["cape"], 0.1)
    vv = K.points(g.data)
    vv = vv + np.stack([0.0022 * np.sin(vv[:, 2] * 130 + vv[:, 1] * 60), 0.003 * np.sin(vv[:, 2] * 95), 0 * vv[:, 0]], 1)
    g.data.vertices.foreach_set("co", vv.astype(np.float32).ravel())
    A.attribut(g, "couture", np.zeros(len(vv)))
    g = fige(g, 1)
    b = U.tube_bas(axe[::5], lambda t: r(t), 7, lambda t_, w_: (t_ * 0.18, w_ * 0.20))
    P.met("pointe", [g], b, 0.010, poids=os_poids(tete=0.75, cou=0.25), densite=0.8, avance=0.004)


def echarpe(P, M):
    """Deux pans qui traînent derrière, menés par l'os du sac."""
    s = P.cape
    for i, (y, l, d, tw) in enumerate(((0.050, 0.42, 0.07, 0.8), (-0.038, 0.32, 0.05, -0.7))):
        t = np.linspace(0, 1, 60)
        dos = (s.rayon((-0.6, y, 1.43), (1, 0, 0)) or (np.array([-0.12, y, 1.43]),))[0]
        L = np.stack([dos[0] - 0.024 - d * t - 0.020 * np.sin(t * 7 + i) * t, y + (0.030 + 0.02 * i) * np.sign(y) * t + 0.014 * np.sin(t * 5 + i * 2), 1.462 - l * t], 1)
        L[:4, 0] += np.linspace(0.05, 0.0, 4)
        nn = np.stack([-np.ones(60), tw * np.sin(t * 4 + i) * 0.8, 0.15 + 0 * t], 1)
        objs, b = A.ruban("pan", L, nn, 0.078, 0.0040, M["echarpe"], bas=9, bombe=0.0, largeur=lambda x: 0.62 + 0.42 * x)
        o = fige(objs[0], 0)
        v = K.points(o.data)
        A.attribut(o, "couture", np.zeros(len(v)))
        # Fronces dans la longueur, et des franges au bout.
        fr = [U.tube("frange", L[-1] + np.cross(A.unit(L[-1] - L[-2]), A.unit(nn[-1])) * k + np.linspace(0, 1, 6)[:, None] * (np.array([0, 0, -0.036]) + 0.006 * np.sin(np.array([k * 400, k * 700, 0]))), 0.0018, 5, M["echarpe"], 0.05) for k in np.linspace(-0.038, 0.038, 17)]
        P.met(f"pan_{i}", [o, *fr], b, 0.008, poids=os_poids(sac=0.85, torse=0.15), teinte=1.0, densite=0.8)
        # L'envers du pan se voit quand il vole.
        b2 = {k: v_.copy() for k, v_ in b.items() if isinstance(v_, np.ndarray)}
        b2["tri"], b2["nor"], b2["pos"] = b2["tri"][:, ::-1], -b2["nor"], b2["pos"] - b2["nor"] * 0.002
        P.met(f"pan_envers_{i}", [o], b2, 0.008, poids=os_poids(sac=0.85, torse=0.15), teinte=1.0, densite=0.4)


CLASSE = Classe("ombre", "matraque", MORPHO, {"tunique": patron_tunique, "pantalon": patron_pantalon, "cape": patron_cape, "capuche": patron_capuche}, lambda: armes_vraies.matieres(matieres()), habille, armes_vraies.matraque, 0x1A1210)
