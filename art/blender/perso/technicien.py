"""Technicien : salopette, pull aux manches retroussées, foulard sur le nez, lunettes dans les cheveux, sac à outils. Visage inventé."""

import math

import bpy
import numpy as np

import armes_vraies
import atours as A
import couture as K
import usine as U
from mannequin import AXES, BRAS, COTES, POIGNETS, Classe, arrondi, botte, ceinture, dome, dome_bas, fige, longues, lunettes, os_poids, patron, plaque
from matieres import Penderie
from costaud import _decale as decale
from tripot.squelette import RANG, REPOS_MONDE

J = "male-young"
MORPHO = {
    f"macrodetails/universal-{J}-averagemuscle-averageweight": 0.55, f"macrodetails/universal-{J}-minmuscle-averageweight": 0.20, f"macrodetails/universal-{J}-averagemuscle-minweight": 0.25,
    f"macrodetails/african-{J}": 0.35, f"macrodetails/asian-{J}": 0.35, f"macrodetails/caucasian-{J}": 0.3,
    "head/head-oval": 0.4, "nose/nose-scale-vert-decr": 0.2, "eyes/*eye-scale-incr": 0.2, "mouth/mouth-angles-up": 0.3, "chin/chin-width-decr": 0.2,
}
TAILLE_Z = 1.030
RETROUSSE = 0.112  # où s'arrête la manche, depuis le poignet


def le_long(v):
    return np.min([np.where(np.linalg.norm(v - at, axis=1) < 0.3, (v - at) @ ax, 9.0) for at, ax in zip(POIGNETS, AXES)], 0)


def patron_pull(c, niveau):
    """Pull de grosse maille, manches remontées sous le coude."""
    poses = [K.leve(76, 70, 15, 12), K.leve(56, 45, 8, 4), {}]
    zone = lambda v, w: ((w[:, BRAS].sum(1) > 0.5) | (v[:, 2] > 0.88)) & (v[:, 2] < 1.58)
    haut = lambda p: abs(p[1]) < 0.16 and p[2] > 1.3
    plans = [((0, 0, 0.978), (0, 0, -1), lambda p: abs(p[1]) < 0.26), ((-0.01, 0, 1.470), (0.30, 0, 1), haut)]
    plans += [(tuple(at + ax * RETROUSSE), tuple(-ax), lambda p, at=at: np.linalg.norm(p - at) < 0.20) for at, ax in zip(POIGNETS, AXES)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.011 + 0.007 * w[:, BRAS].sum(1) * np.clip((le_long(v) - RETROUSSE - 0.02) / 0.04, 0, 1) - 0.004 * (le_long(v) < RETROUSSE + 0.02))
    r = c.pose(points=v, poids=w)
    b = w[:, BRAS].sum(1)
    long = le_long(r)
    tenu = np.zeros(len(r))
    tenu[(b < 0.3) & (np.abs(r[:, 2] - TAILLE_Z) < 0.013)] = 1
    tenu[(b < 0.3) & (r[:, 2] + 0.3 * r[:, 0] > 1.452)] = 1
    tenu[(b > 0.5) & (long < long[b > 0.5].min() + 0.016)] = 1
    coude = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"avantbras_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.55 + 0.6 * np.exp(-((coude / 0.13) ** 2)) + 0.3 * np.exp(-(((r[:, 2] - 1.12) / 0.07) ** 2)) * (b < 0.4)
    ample[(b < 0.3) & (r[:, 2] > 1.36)] = 0.2
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.120, ample_carte=np.clip(ample, 0, 1), raide=18, plie=2.6, images=30, repos=14)


def patron_salopette(c, niveau):
    """Jambes larges de salopette, jusqu'à la cheville."""
    poses = [K.leve(50, 40, 32), K.leve(50, 40, 14), {}]
    zone = lambda v, w: (w[:, BRAS].sum(1) < 0.5) & (v[:, 2] < 1.09) & (v[:, 2] > 0.05)
    plans = [((0, 0, 1.066), (0, 0, 1), None), ((0, 0, 0.150), (0, 0, -1), None)]
    v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.004 + 0.020 * np.clip((1.00 - v[:, 2]) / 0.10, 0, 1) + 0.006 * np.clip((0.45 - v[:, 2]) / 0.2, 0, 1))
    r = c.pose(points=v, poids=w)
    tenu = np.where((r[:, 2] > 1.020) | (r[:, 2] < 0.166), 1.0, 0.0)
    genou = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"tibia_{x}"].translation), axis=1) for x in "gd"], 0)
    ample = 0.60 + 0.45 * np.exp(-((genou / 0.14) ** 2)) + 0.55 * np.exp(-(((r[:, 2] - 0.21) / 0.06) ** 2))
    return (v, f, w, f0, n0), poses, tenu, dict(ample=0.105, ample_carte=np.clip(ample, 0, 1), raide=26, plie=2.6, images=30, repos=16)


def matieres():
    M = Penderie("young_african_male/young_darkskinned_male_diffuse.png", teint=0xF0D2B8, hale=0.35, iris="brown", cheveux=(0x120D0B, 0x3E2C24))
    # Un voleur : des tons rabattus. Le foulard se cuit en gris moyen, la couleur du joueur s'y lit en sourdine.
    M.tissu("veste", 0x453D34, 0x786D5F, 0x1A1612, 0.95, 260.0, 1.5)
    M.tissu("sombre", 0x1F2A39, 0x4C5D73, 0x0A0F17, 0.90, 600.0, 1.0)
    M.tissu("foulard", 0x8A8682, 0xAEAAA4, 0x3C3836, 0.92, 500.0, 0.8)
    M.cuir("cuir_clair", 0x553A24, 0x6E4C30, 0xB08A60, 0x261609, 0.46)
    M.simple("verre", 0x5A4A30, 0x3E3220, 0.10, 0.0)
    M.simple("orange", 0x94481C, 0x743612, 0.50, 0.0, 0xE0B48A)
    return M


INCL = math.radians(10)
COIFFE = np.array([-0.012, 0.0, 1.640])
CH, CV = np.array([math.cos(INCL), 0, math.sin(INCL)]), np.array([-math.sin(INCL), 0, math.cos(INCL)])


def habille(P, M, dit):
    P.mains(({2: (30, 42, 22), 3: (62, 74, 42), 4: (66, 76, 44), 5: (70, 74, 44)}, (18, 26, 22)), ({2: (14, 20, 12), 3: (19, 25, 14), 4: (24, 29, 16), 5: (29, 32, 18)}, (6, 12, 10)))
    P.tete(lambda v: ((v - COIFFE) @ CV > 0.040) | (v[:, 2] < 1.440))
    avant_bras(P)
    objs, bas = P.haut("pull", dos=False, fil="fil")
    P.met("pull", objs, bas, 0.013, densite=0.85)
    objs, bas = P.bas("salopette", bottes=0.150, genoux="sombre", poches=((0.02, 0.205, 0.760, 0.130, 0.160),), fil="fil_cuir")
    P.met("salopette", objs, bas, 0.014, densite=0.8)
    dit("vêtements")
    soulier = P.c.ajuste("clothes/shoes04")
    poids = P.c.nos_poids(soulier[4])
    vs = P.c.pose(points=soulier[0], poids=poids)
    for s, sg in COTES:
        botte(P, M, s, sg, (*soulier[:4], poids), vs, P.corps, haut=0.190, lacets=False, cuir="cuir_clair", droit=True)
        ourlet(P, M, s)
        manche(P, M, s)
    p, n = ceinture(P, M, [P.buste, P.pant], TAILLE_Z, large=0.040, cuir="cuir_clair", dehors=0.009)
    bavette(P, M)
    outils(P, M, p, n)
    bobine(P, M, p, n)
    bracelet(P, M)
    col(P, M)
    foulard(P, M)
    tignasse(P, M)
    P.dessous = {"pull": ["bavette", "ceinture", "foulard"], "salopette": ["pull", "ourlet_g", "ourlet_d"], "tete": ["foulard", "cheveux"], "main_g": ["pull", "manche_g", "bracelet"], "main_d": ["pull", "manche_d"]}
    dit("équipement")


def col(P, M, z=1.470, l=0.036):
    """Le col du pull : un bourrelet de côtes, au ras du foulard."""
    at, x = np.array([-0.014, 0, z]), A.unit(np.array([1, 0, -0.36]))
    p = A.tour_de([P.corps], at, x, (0, 1, 0), 140, flou=4, loin=0.13)
    n = A.unit(p - at)
    objs, b = A.ruban("col", p + n * 0.007, n + (0, 0, 0.35), l, 0.0085, M["veste"], ferme=True, bas=14, bombe=0.004)
    P.met("col", objs, b, 0.010, poids=os_poids(torse=0.6, cou=0.4), densite=0.8)


def avant_bras(P):
    """Les mains nues, et l'avant-bras jusqu'à la manche."""
    for s, i in (("g", 0), ("d", 1)):
        W = P.c.W
        k = W[:, RANG[f"main_{s}"]] + W[:, RANG[f"avantbras_{s}"]] + W[:, RANG[f"bras_{s}"]]
        long = (P.v - POIGNETS[i]) @ AXES[i]
        o, bas = P.chair(f"main_{s}", lambda q: (k[q] > 0.9).all() and (long[q] < RETROUSSE + 0.035).any(), 3)
        A.attribut(o, "ourlet", np.zeros(len(o.data.vertices)))
        P.met(f"main_{s}", [o], bas, 0.004, densite=1.0)


def ourlet(P, M, s):
    """Le bas du pantalon roulé deux fois, l'envers plus clair."""
    ge, ch = (np.array(REPOS_MONDE[f"{o}_{s}"].translation) for o in ("tibia", "pied"))
    ax = A.unit(ge - ch)
    o, b, _ = A.manchon("ourlet", [P.pant], ch - ax * 0.004, ax, (1, 0, 0), np.cross(ax, (1, 0, 0)), 0.054, 0.118, 0.0060, M["sombre"], M["fil_cuir"], jeu=0.004, loin=0.14, marge=0.006)
    P.met(f"ourlet_{s}", o, b, 0.010, poids=os_poids(**{f"tibia_{s}": 1}), densite=0.8)


def manche(P, M, s):
    """La manche roulée sous le coude : un bourrelet de maille."""
    m = np.array(REPOS_MONDE[f"main_{s}"])
    o, b, _ = A.manchon("revers_manche", [P.corps, P.veste], m[:3, 3], m[:3, 2], m[:3, 0], m[:3, 1], RETROUSSE - 0.012, RETROUSSE + 0.032, 0.0085, M["veste"], None, jeu=0.002, loin=0.12)
    P.met(f"manche_{s}", o, b, 0.010, poids=os_poids(**{f"avantbras_{s}": 1}), densite=0.8)


def bavette(P, M):
    """La bavette, sa poche à crayons, deux bretelles à boucles qui se croisent dans le dos."""
    o, b = plaque("bavette", P.fin, (0.14, 0, 1.165), (0, 1, 0), 0.250, 0.250, 0.0055, M["sombre"], M["fil_cuir"], n=40, bas=(4, 5), dehors=0.004)
    fin = A.Surface(b["pos"], b["tri"], None)
    o += A.poche("poche", fin, (0.16, -0.010, 1.185), (0, 1, 0), 0.150, 0.110, M["sombre"], M["fil_cuir"], rabat=0.24)
    for y, mat in ((0.030, "orange"), (0.046, "laiton")):
        q = fin.rayon((0.5, y, 1.225), (-1, 0, 0))[0] + (0.010, 0, 0)
        o.append(U.tube("crayon", np.array([q - (0.002, 0, 0.040), q, q + (0.002, 0.001, 0.034)]), 0.0042, 8, M[mat], 0.05))
    P.met("bavette", o, b, 0.010, surface=P.buste, avance=0.004)
    for s, sg in COTES:
        # Dans un plan qui passe par l'épaule, de la bavette au dos, où elles se croisent.
        pts = []
        for t in np.linspace(math.radians(2), math.radians(249), 70):
            y = np.interp(math.degrees(t), [0, 70, 110, 160, 222, 249], [0.092, 0.098, 0.096, 0.060, -0.070, -0.100]) * sg
            c, d_ = np.array([-0.012, y, 1.275]), np.array([math.cos(t), 0, math.sin(t)])
            q = P.buste.rayon(c + d_ * 0.6, -d_, 0.6)
            if q:
                pts.append(q[0] + q[1] * 0.004)
        L = A.doux(A.reechantillonne(np.array(pts), 96)[0], 5, False)
        N = A.doux(A.unit(np.array([P.buste.pres(x)[1] for x in L])), 6, False)
        o, b = A.ruban("bretelle", L + N * 0.0045, N, 0.034, 0.0036, M["sombre"], bas=17, fil=M["fil_cuir"], marge=0.004)
        k = 5
        m = U.repere(L[k] + N[k] * 0.0100, L[k + 1] - L[k], N[k])
        o.append(U.tube("boucle", np.array([m[:3, 3] + m[:3, 0] * x + m[:3, 1] * y for x, y in arrondi(np.array([(-0.018, -0.022), (0.018, -0.022), (0.018, 0.022), (-0.018, 0.022)]), 0.005)]), 0.0026, 8, M["laiton"], 0.05, ferme=True))
        bt = U.tour("bouton", U.profil([(0, 0.0050), (0.006, 0.0046, 0.002), (0.0092, 0.0010, 0.001), (0.0092, -0.002)], 0.0005), 26, M["laiton"], sens=-1)
        o.append(U.disperse("bouton", bt, [U.repere(L[1] + N[1] * 0.0085, (0, 1, 0), N[1])], M["laiton"]))
        P.met(f"bretelle_{s}", o, b, 0.010, surface=P.buste)


def outils(P, M, p, n):
    """Le sac à outils sur la hanche gauche : cuir clair, rabat ouvert, manches qui dépassent."""
    k = int(97 / 360 * len(p))
    m = np.eye(4)
    t = A.unit(p[(k + 1) % len(p)] - p[k])
    l, e, h = 0.200, 0.078, 0.165
    m[:3, 0], m[:3, 1], m[:3, 2] = -t, n[k], (0, 0, 1)
    m[:3, 3] = p[k] + n[k] * (e / 2 + 0.016) - (0, 0, 0.115)
    o = [A.boite("sac", m, l, e, h, M["cuir_clair"], 0.018, 6)]
    r = decale(m, 0, 0.004, h / 2 - 0.030)
    o.append(A.boite("bandeau", r, l + 0.006, e + 0.006, 0.046, M["cuir"], 0.010, 5))
    f = decale(m, 0, e / 2 + 0.0004, -0.018)
    s = arrondi(np.array([(-l / 2 + 0.014, -0.058), (l / 2 - 0.014, -0.058), (l / 2 - 0.014, 0.046), (-l / 2 + 0.014, 0.046)]), 0.014)
    o.append(A.points_de_couture("sac_fil", np.array([f[:3, 3] + f[:3, 0] * x + f[:3, 2] * y for x, y in s]), n[k], M["fil_cuir"], ferme=True))
    o.append(A.boite("poche", decale(m, 0.030, e / 2 + 0.008, -0.026), 0.110, 0.018, 0.085, M["cuir"], 0.006, 4))
    for x in (-0.055, 0.085):
        g = decale(r, x, e / 2 + 0.005, 0)
        clou = U.tour("rivet", U.profil([(0, 0.0036), (0.0040, 0.0032, 0.0015), (0.0066, 0.0006, 0.001), (0.0066, -0.001)], 0.0004), 20, M["laiton"], sens=-1)
        o.append(U.disperse("rivet", clou, [U.repere(g[:3, 3], g[:3, 0], g[:3, 1])], M["laiton"]))
    pas = [A.boite("passant", decale(m, x, -e / 2 - 0.002, h / 2 + 0.016), 0.030, 0.012, 0.075, M["cuir"], 0.003, 3) for x in (-0.055, 0.055)]
    w = os_poids(bassin=0.85, cuisse_g=0.15)
    P.met("sac", o + pas, A.boite_bas(m, l + 0.004, e + 0.005, h + 0.002, faces="abcdef"), 0.012, poids=w, densite=0.85)
    haut = decale(m, 0, 0, h / 2)
    # Tournevis, marteau, clé : trois manches de tailles différentes.
    X, Y, Z = haut[:3, 0], haut[:3, 1], haut[:3, 2]
    B = haut[:3, 3]
    tv = lambda x, y, a, b: (B + X * x + Y * y, A.unit(Z + X * a + Y * b))
    pieces = []
    q, d = tv(-0.062, 0.012, -0.12, 0.05)
    m1 = U.repere(q, Y, d)
    c = U.tour("tournevis", U.profil([(0, 0.112), (0.009, 0.110, 0.005), (0.0135, 0.092, 0.006), (0.0100, 0.062, 0.006), (0.0140, 0.030, 0.006), (0.0085, 0.012, 0.003), (0.0040, 0.008), (0.0040, -0.030)], 0.0012), 36, M["orange"], sens=-1)
    pieces.append((U.disperse("tournevis", c, [m1], M["orange"]), q, d, 0.112, 0.0130))
    q, d = tv(-0.028, -0.010, 0.10, -0.06)
    m2 = U.repere(q, Y, d)
    c = U.tour("tournevis", U.profil([(0, 0.090), (0.008, 0.088, 0.004), (0.0115, 0.074, 0.005), (0.0085, 0.050, 0.005), (0.0120, 0.024, 0.005), (0.0070, 0.008, 0.002), (0.0035, 0.004), (0.0035, -0.030)], 0.0012), 36, M["cuir_noir"], sens=-1)
    pieces.append((U.disperse("tournevis", c, [m2], M["cuir_noir"]), q, d, 0.090, 0.0112))
    for k_, (o_, q, d, L, r_) in enumerate(pieces):
        b = U.tube_bas(np.array([q - d * 0.01, q + d * L * 0.5, q + d * L]), r_, 5, lambda t_, w_: (t_ * L, w_ * r_ * 6))
        P.met(f"tournevis_{k_}", [o_], b, 0.005, poids=w, densite=0.7, crans="hm" if k_ == 0 else "h")
    # La clé plate : une fourche ouverte.
    q, d = tv(0.052, 0.0, 0.14, 0.0)
    mk = U.repere(q + d * 0.045, d, Y)
    tige = A.boite("cle", mk, 0.150, 0.017, 0.006, M["acier"], 0.002, 3)
    a = np.linspace(math.radians(48), math.radians(312), 40)
    tete = U.tube("fourche", q + d * 0.128 + (np.cos(a) * 0.0165)[:, None] * d + (np.sin(a) * 0.0165)[:, None] * np.cross(Y, d), lambda t: 0.0062, 10, M["acier"], 0.05)
    P.met("cle", [tige, tete], U.reunit(A.boite_bas(mk, 0.150, 0.017, 0.006, faces="abcf"), (lambda u: u | {"uv": u["uv"] + (0, 0.024)})(U.tube_bas((q + d * 0.128 + (np.cos(a) * 0.0165)[:, None] * d + (np.sin(a) * 0.0165)[:, None] * np.cross(Y, d))[::8], 0.0064, 4, lambda t_, w_: (t_ * 0.07, w_ * 0.03)))), 0.004, poids=w, densite=0.7, crans="hm")


def bobine(P, M, p, n):
    """Un rouleau de câble pendu à droite."""
    k = int(262 / 360 * len(p))
    c = p[k] + n[k] * 0.034 - (0, 0, 0.082)
    u, v = A.unit(np.cross((0, 0, 1.0), n[k])), np.array([0, 0, 1.0])
    g = np.random.default_rng(4)
    o = []
    for i in range(9):
        t = np.linspace(0, U.TAU, 90, endpoint=False)
        R = 0.055 + g.normal(0, 0.0035)
        o.append(U.tube("cable", c + n[k] * g.normal(0, 0.0075) + (np.cos(t) * R)[:, None] * u + (np.sin(t) * (R + 0.006))[:, None] * v + n[k] * (0.003 * np.sin(t * 2 + i))[:, None], 0.0045, 8, M["orange"], 0.05, ferme=True))
    o.append(A.ruban("lien", c + v * 0.060 + np.stack([np.cos(t[::3]), 0 * t[::3], np.sin(t[::3])], 1) @ np.stack([n[k], u, v]) * 0.0185, np.stack([np.cos(t[::3]), 0 * t[::3], np.sin(t[::3])], 1) @ np.stack([n[k], u, v]), 0.020, 0.0025, M["cuir"], ferme=True, bas=6)[0][0])
    t, q = np.linspace(0, U.TAU, 13), np.linspace(0, U.TAU, 6)
    d = np.cos(t)[:, None] * u + np.sin(t)[:, None] * v * 1.1
    N = np.cos(q)[:, None, None] * d[None] + np.sin(q)[:, None, None] * n[k]
    P.met("bobine", o, A.bas_nappe(c + 0.055 * d[None] + 0.0155 * N, N), 0.010, poids=os_poids(bassin=0.85, cuisse_d=0.15), densite=0.6)


def bracelet(P, M):
    """Le bracelet à impulsion : cuir, boîtier d'acier, hublot ambré qui luit."""
    m = np.array(REPOS_MONDE["main_g"])
    ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1]
    o, b, peau = A.manchon("bracelet", [P.corps], m[:3, 3], ax, xx, yy, 0.022, 0.078, 0.0050, M["cuir"], M["fil_cuir"], jeu=0.002, loin=0.09)
    P.met("bracelet", o, b, 0.007, poids=os_poids(avantbras_g=0.95, main_g=0.05))
    q = peau(0.050)
    k = int(np.argmax((q - m[:3, 3]) @ yy))
    d = A.unit(q[k] - m[:3, 3] - ax * 0.050)
    c = U.repere(q[k] + d * 0.008, ax, d)
    o = [A.boite("boitier", c, 0.050, 0.040, 0.020, M["acier"], 0.004, 4)]
    for x, y in ((-0.020, -0.015), (0.020, -0.015), (0.020, 0.015), (-0.020, 0.015)):
        v = U.tour("vis", U.profil([(0, 0.0012), (0.0024, 0.0010, 0.0005), (0.0030, -0.001)], 0.0003), 16, M["laiton"], sens=-1)
        g = c.copy()
        g[:3, 3] = c[:3, 3] + c[:3, 0] * x + c[:3, 1] * y + d * 0.0102
        o.append(U.disperse("vis", v, [g], M["laiton"]))
    t = np.linspace(0, U.TAU, 40, endpoint=False)
    o.append(U.tube("lunette", c[:3, 3] + d * 0.0105 + 0.0125 * (np.cos(t)[:, None] * c[:3, 0] + np.sin(t)[:, None] * c[:3, 1]), 0.0022, 8, M["laiton"], 0.05, ferme=True))
    P.met("boitier", o, A.boite_bas(c, 0.051, 0.041, 0.021, faces="abcdf"), 0.005, poids=os_poids(avantbras_g=0.95, main_g=0.05))
    h = c[:3, 3] + d * 0.0118
    v = U.tour("hublot", U.profil([(0.0, 0.0022), (0.008, 0.0016), (0.0115, -0.0012)], 0.001), 32, M["lueur"], sens=-1)
    v = U.disperse("hublot", v, [U.repere(h, ax, d)], M["lueur"])
    a = np.linspace(0, U.TAU, 9)[:-1]
    B = np.array([h + 0.0115 * (np.cos(a)[:, None] * c[:3, 0] + np.sin(a)[:, None] * c[:3, 1]), np.repeat((h + d * 0.0022)[None], 8, 0)])
    b = A.bas_nappe(B, np.repeat(np.repeat(d[None, None], 2, 0), 8, 1), ferme=True)
    b["tri"] = b["tri"][:8] if False else b["tri"]
    b["lueur"] = np.full(len(b["pos"]), 0.5)
    P.met("hublot", [v], b, 0.003, poids=os_poids(avantbras_g=0.95, main_g=0.05), densite=0.7, defaut=(0.88, 0.40, 0.10))
    P.points = {"bout_impulsion": ("avantbras_g", h + d * 0.004, d)}


def foulard(P, M, pointe=True, haut=0.066):
    """Un foulard noué dans la nuque, remonté sur le nez, dont la pointe tombe sur la poitrine ; sans `pointe`, un masque de toile."""
    n = 160
    th = np.linspace(0, U.TAU, n, endpoint=False)
    # De bas en haut : le cou, le menton, le nez. L'avant monte plus haut que l'arrière.
    H = np.linspace(0, 1, 34)
    c, y = np.cos(th), np.sin(th)
    av = np.clip(c, 0, 1) ** 0.8
    bas_ = 1.466 - 0.030 * av
    haut_ = 1.512 + haut * np.clip((c + 0.35) / 1.35, 0, 1) ** 1.1
    R = np.zeros((len(H), n))
    axe = lambda z: np.array([0.012 if z > 1.50 else 0.012 - (1.50 - z) * 0.5, 0, z])
    P3 = np.zeros((len(H), n, 3))
    for i, k in enumerate(H):
        for j in range(n):
            z = bas_[j] * (1 - k) + haut_[j] * k
            o, d = axe(z), np.array([c[j], y[j], 0])
            h = P.corps.rayon(o + d * (0.17 if z > 1.49 else 0.13), -d, 0.17)
            R[i, j] = (h[0] - o) @ d if h else 0.06
    # Tendu entre le nez et la mâchoire : il ne descend pas dans les creux.
    for _ in range(10):
        g = np.pad(R, ((1, 1), (0, 0)), mode="edge")
        R = np.maximum(R, (g[:-2] + g[2:]) / 2 - 0.0003)
    for _ in range(4):
        R = np.maximum(R, (np.roll(R, 1, 1) + np.roll(R, -1, 1)) / 2)
    for i, k in enumerate(H):
        z = bas_ * (1 - k) + haut_ * k
        pli = 0.0022 * np.sin(z * 260 + 3.0 * np.abs(y) + 1.5 * c) * np.clip(1.2 - k, 0, 1) + 0.0026 * np.sin(z * 120 + 5 * np.abs(y)) * (np.abs(y) > 0.2) * (1 - k * 0.6) + 0.0012 * np.sin(th * 9 + k * 5) * (1 - k)
        for j in range(n):
            P3[i, j] = axe(z[j]) + np.array([c[j], y[j], 0]) * (R[i, j] + 0.0048 + pli[j])
    D = np.stack([np.repeat(c[None], len(H), 0), np.repeat(y[None], len(H), 0), 0 * R], -1)
    N = A.unit(np.cross(np.roll(P3, -1, 1) - np.roll(P3, 1, 1), np.gradient(P3, axis=0)))
    N = N if (N * D).sum() > 0 else -N
    G = np.concatenate([(P3[0] - D[0] * 0.006)[None], P3, (P3[-1] - N[-1] * 0.0016 + (0, 0, 0.0012))[None], (P3[-1] - N[-1] * 0.0045 - (0, 0, 0.002))[None]])
    o = [fige(A.nappe("foulard", G, M["foulard"], ferme=True), 1)]
    o.append(A.points_de_couture("foulard_fil", P3[-2] + N[-2] * 0.0002, N[-2], M["fil"], long=0.003, vide=0.003, r=0.0004, ferme=True))
    kj = np.linspace(0, n, 19).astype(int)[:-1]
    ii = [0, 9, 18, 26, 33]
    b = A.bas_nappe(P3[ii][:, kj], N[ii][:, kj], ferme=True)
    t = np.clip((b["pos"][:, 2] - 1.470) / 0.045, 0, 1)[:, None]
    b["w"] = os_poids(cou=1)[None] * (1 - t) + os_poids(tete=1)[None] * t
    P.met("foulard", o, b, 0.010, densite=1.25, teinte=1.0 if pointe else 0.0, avance=0.007)
    if not pointe:
        return
    # La pointe devant, et le nœud derrière avec ses deux bouts.
    v, u = np.linspace(0, 1, 26)[:, None], np.linspace(-1, 1, 30)[None]
    y_, z_ = u * 0.078 * (1 - v**1.15), 1.462 - 0.105 * v - 0.012 * (1 - u**2) * (1 - v)
    B = np.zeros((26, 30, 3))
    for i in range(26):
        for j in range(30):
            q = P.buste.rayon((0.5, y_[i, j], z_[i, j]), (-1, 0, 0)) or P.corps.rayon((0.5, y_[i, j], z_[i, j]), (-1, 0, 0))
            B[i, j] = q[0] + (0.010 + 0.0035 * math.sin(u[0, j] * 7 + v[i, 0] * 3) + 0.004 * (1 - v[i, 0]), 0, 0)
    for _ in range(3):
        B[1:-1, 1:-1] = (B[:-2, 1:-1] + B[2:, 1:-1] + B[1:-1, :-2] + B[1:-1, 2:]) / 4
    N2 = np.repeat(np.repeat(np.array([[[1.0, 0, 0.15]]]), 26, 0), 30, 1) + np.array([0, 1.0, 0]) * (u * 0.4)[..., None]
    o = [fige(A.nappe("pointe", B, M["foulard"]), 1), fige(A.nappe("pointe_envers", B - (0.003, 0, 0), M["foulard"], sens=-1), 1)]
    i, j = np.linspace(0, 25, 4).astype(int), np.linspace(0, 29, 5).astype(int)
    P.met("pointe", o, A.bas_nappe(B[i][:, j], A.unit(N2[i][:, j])), 0.007, poids=os_poids(torse=0.75, cou=0.25), teinte=1.0)
    q = P3[16, n // 2] + (-0.006, 0, 0)
    o = [U.tube("noeud", q + np.array([(0.004, 0.020, 0.004), (-0.010, 0.012, 0.010), (-0.012, -0.004, 0.0), (-0.008, -0.016, -0.008), (0.002, -0.020, -0.002)]) @ np.eye(3), 0.0095, 12, M["foulard"], 0.05)]
    L = []
    for sg, l in ((1, 0.080), (-1, 0.066)):
        t = np.linspace(0, 1, 16)
        ax = q + np.stack([-0.012 - 0.016 * np.sin(t * 2.4), sg * (0.008 + 0.030 * t), -0.006 - l * t], 1)
        g, b = A.ruban("bout", ax, np.array([-1.0, 0.3 * sg, 0.1]), 0.030, 0.0030, M["foulard"], bas=4, largeur=lambda x: 0.45 + 0.75 * x, bombe=0.002)
        o += g
        L.append(b | {"uv": b["uv"] + (0, 0.045 * (sg > 0))})
    P.met("noeud", o, U.reunit(*L), 0.010, poids=os_poids(cou=0.5, tete=0.5), densite=0.8, crans="hm", teinte=1.0)


def tignasse(P, M):
    """Des boucles serrées, en bataille, et les lunettes de travail par-dessus."""
    th, ring, S, R, N = dome(P.crane, COIFFE, CH, CV, 0.112, marge=0.010, droit=2.1, rond=2.0, garde=0.010)
    n = len(th)
    g = np.random.default_rng(9)
    brins, mec = [], []
    # La naissance des cheveux : plus haute devant, elle descend derrière les oreilles.
    c = np.cos(th)
    descend = 0.058 * np.clip((0.25 - c) / 1.25, 0, 1) ** 0.8 - 0.020 * np.clip(c, 0, 1)
    D = A.unit(R[0] - COIFFE)
    ct = COIFFE + CV * 0.010
    for _ in range(1500):
        j = g.integers(n)
        s = g.uniform(-0.8, 1.0)
        if s < 0:
            p = R[0, j] + CV * s * descend[j]
        else:
            p = R[min(59, int(s**0.62 * 59)), j]
        d = A.unit(p - ct)
        h = P.crane.rayon(ct + d * 0.25, -d, 0.25)
        if not h or (s >= 0 and (h[0] - COIFFE) @ CV < 0.026 + 0.022 * max(0, c[j]) and c[j] > 0.55):
            continue
        q, nn = h
        u = A.unit(np.cross(nn, g.normal(size=3)))
        v = np.cross(nn, u)
        L = g.uniform(0.018, 0.040) * (1.15 if s > 0.2 else 0.65)
        t = np.linspace(0, 1, 26)
        r = g.uniform(0.0035, 0.0070) * (0.35 + 0.65 * t)
        a = t * U.TAU * g.uniform(1.2, 2.4) + g.uniform(0, 6)
        penche = A.unit(nn + g.normal(0, 0.38, 3) + CV * 0.15)
        pts = q + penche * (t * L)[:, None] + (np.cos(a) * r)[:, None] * u + (np.sin(a) * r)[:, None] * v - nn * 0.002
        e = g.uniform(0.0011, 0.0021)
        o = U.tube("boucle", pts, lambda x, e=e: e * (1.0 - 0.6 * x**3), 5, None, 0.05)
        w, f = U.lit(o)
        bpy.data.objects.remove(o)
        brins.append((w, f))
        mec.append(np.full(len(w), g.uniform(0.0, 1.0)))
    k = np.cumsum([0] + [len(v) for v, _ in brins])
    masse = U.maillage("cheveux", np.concatenate([v for v, _ in brins]), np.concatenate([t + d for (_, t), d in zip(brins, k)]), mat=M["cheveux"])
    A.attribut(masse, "meche", np.concatenate(mec))
    # Sous les boucles, une calotte sombre : pas de peau entre deux mèches.
    jupe = np.array([R[0] - CV * (descend * k)[:, None] - D * 0.004 for k in np.linspace(0.9, 0.0, 6)[:-1]])
    base = np.concatenate([jupe, R - N * 0.005])
    for i in range(len(base)):
        for j in range(0, n):
            d = A.unit(base[i, j] - ct)
            h = P.crane.rayon(ct + d * 0.25, -d, 0.25)
            if h:
                base[i, j] = ct + d * ((h[0] - ct) @ d + (0.0035 if i > 0 else -0.001))
    fond = A.nappe("fond", base, M["cheveux"], ferme=True)
    A.attribut(fond, "meche", np.zeros(base.shape[0] * base.shape[1]))
    # Léger : un volume bosselé, qui garde un contour irrégulier.
    rangs = np.array([0, 5, 16, 28, 40, 52, len(base) - 1])
    ep = np.where(np.arange(len(base)) == 0, 0.002, 0.022)[:, None] * np.clip(np.arange(len(base)) / 8, 0.1, 1)[:, None]
    bosse = 0.006 * np.sin(th * 7 + np.arange(len(base))[:, None] * 0.7) + 0.005 * np.sin(th * 4 - np.arange(len(base))[:, None] * 0.35)
    NB = np.concatenate([np.repeat(D[None], 5, 0), N])
    b = dome_bas(base + NB * (ep + bosse * (np.arange(len(base)) > 3)[:, None])[..., None], NB, rangs, 18)
    P.met("cheveux", [masse, fond], b, 0.022, relief=0.6, poids=os_poids(tete=1), densite=0.95)
    i = 15
    lunettes(P, M, R[i] + N[i] * 0.017, N[i], CH, ecart=0.38, taille=0.86, sangle="cuir", monture="cuir")


CLASSE = Classe("technicien", "pistolet", MORPHO, {"pull": patron_pull, "salopette": patron_salopette}, lambda: armes_vraies.matieres(matieres()), habille, armes_vraies.pistolet, 0x120C0A, clarte=1.2)
