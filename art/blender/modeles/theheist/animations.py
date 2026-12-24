"""Les animations communes aux personnages. Noms et temps repris dans docs/MODELES.md."""

import math

from tripot.anim import clip, cycle, miroir, pas
from tripot.squelette import VRAI

TAU = math.tau
sin, cos = math.sin, math.cos

# La garde : jambes un peu fléchies, prêt à filer.
GARDE = {
    "bassin.z": -0.034, "bassin.pl": 4, "bassin.la": -8, "dos.pl": 3, "torse.pl": 4, "torse.la": 10, "cou.pl": 4, "tete.pl": -7, "tete.la": -2,
    "pied_g.x": 0.075, "pied_d.x": -0.075, "pied_g.y": 0.035, "pied_d.y": -0.045, "pied_g.la": 10, "pied_d.la": 26, "genou_g.ec": 4, "genou_d.ec": 6,
    "bras_g.ec": 13, "bras_d.ec": 13, "bras_g.av": 4, "bras_d.av": -2, "bras_g.to": 14, "bras_d.to": 14,
    "avantbras_g.fl": 24, "avantbras_d.fl": 28, "main_g.pl": 8, "main_d.pl": 8,
}


def avec(*ps, **k):
    out = {}
    for p in ps:
        out.update(p)
    out.update({a.replace("__", "."): v for a, v in k.items()})
    return out


# --- Sur place ---------------------------------------------------------------------------------------------


def souffle(d, k=1.0):
    def f(t, p):
        a = TAU * t / d
        p["torse.pl"] = p.get("torse.pl", 0) - 1.6 * k * sin(a)
        p["epaule_g.ec"] = p.get("epaule_g.ec", 0) + 2.2 * k * sin(a - 0.4)
        p["epaule_d.ec"] = p.get("epaule_d.ec", 0) + 2.2 * k * sin(a - 0.4)
        p["bassin.z"] = p.get("bassin.z", 0) + 0.004 * k * sin(a - 0.8)
        p["avantbras_g.fl"] = p.get("avantbras_g.fl", 0) + 2.5 * k * sin(a - 1.0)
        p["avantbras_d.fl"] = p.get("avantbras_d.fl", 0) + 2.5 * k * sin(a - 1.2)
        p["sac.pl"] = 1.5 * k * sin(a - 0.6)

    return f


clip("idle", 4.0, {
    0.0: {"tete.la": 0, "torse.la": 10, "bassin.y": 0.0, "bassin.ro": 0, "tete.pl": -6},
    0.9: {"tete.la": 26, "torse.la": 16, "tete.pl": -3},
    1.5: {"tete.la": 26, "torse.la": 16, "bassin.y": 0.016, "bassin.ro": -2},
    2.3: {"tete.la": -24, "torse.la": 3, "tete.pl": -7},
    3.1: {"tete.la": -24, "torse.la": 3, "bassin.y": -0.014, "bassin.ro": 2},
}, GARDE, boucle=True, ips=12, plus=souffle(2.0))


# --- Marche et course ---------------------------------------------------------------------------------------


def allure(v, T, appui, avant, leve, talon, repli, haut, rebond, phase_rebond, pl, bras, coude, tors, balance, ecart=-0.035):
    def pose(f):
        p = {}
        for c, d in (("g", 0.0), ("d", 0.5)):
            x, z, a, o = pas(f + d, v, T, appui, avant, leve, talon, repli=repli)
            p |= {f"pied_{c}.x": x, f"pied_{c}.z": z, f"pied_{c}.pl": a, f"orteils_{c}.or": -o, f"pied_{c}.la": 4, f"pied_{c}.y": ecart if c == "g" else -ecart}
        a = TAU * f
        # Le bassin suit la jambe avant, les épaules partent à l'opposé, la tête reste vers l'avant.
        s = cos(a - 0.12)
        p["bassin.z"] = haut + rebond * cos(2 * a - phase_rebond)
        p["bassin.y"] = balance * sin(a - 0.1)
        p["bassin.la"] = -tors * 0.55 * s
        p["bassin.ro"] = -balance * 150 * sin(a - 0.05)
        p["bassin.pl"] = pl * 0.45
        p["dos.pl"] = pl * 0.25
        p["torse.pl"] = pl * 0.3 + rebond * 90 * cos(2 * a - phase_rebond - 0.9)
        p["torse.la"] = tors * 1.35 * cos(a - 0.3)
        p["torse.ro"] = balance * 90 * sin(a - 0.05)
        p["cou.pl"] = -pl * 0.25
        p["tete.pl"] = -pl * 0.45 - rebond * 60 * cos(2 * a - phase_rebond - 1.5)
        p["tete.la"] = -tors * 0.7 * cos(a - 0.3)
        p["sac.pl"] = 6 * rebond / 0.03 * cos(2 * a - phase_rebond - 1.9)
        p["sac.ro"] = 3 * cos(a - 1.0)
        for c, sens in (("g", -1), ("d", 1)):
            k = sens * cos(a - 0.22)
            l = sens * cos(a - 0.62)
            p[f"bras_{c}.av"] = bras * k + bras * 0.12
            p[f"bras_{c}.ec"] = 12 + 4 * abs(k)
            p[f"bras_{c}.to"] = 16 + 10 * k
            p[f"avantbras_{c}.fl"] = coude + coude * 0.42 * l
            p[f"main_{c}.pl"] = 10 + 8 * l
            p[f"epaule_{c}.av"] = 9 * k
        return p

    return pose


# Cadence : de vrais coureurs font 3,1 pas par seconde à 5,6 m/s (Dorn, Schache et Pandy, 2012) ; les jambes courtes du corps
# jouet en demandent 3,4. Durée du cycle, part d'appui, pose du pied devant : la semelle ne glisse pas de plus de 5 mm.
MARCHE, TROT, COURSE, CHARGE = ((0.74, 0.52, 0.375), (0.70, 0.33, 0.34), (0.64, 0.23, 0.34), (0.56, 0.22, 0.34)) if VRAI else ((0.70, 0.53, 0.36), (0.64, 0.34, 0.33), (0.58, 0.24, 0.33), (0.52, 0.23, 0.33))
cycle("walk", MARCHE[0], allure(2.2, *MARCHE, 0.085, 42, 52, -0.062, 0.018, 2.6, 9, 36, 36, 9, 0.016), speed=2.2, steps=[0.0, 0.5])
cycle("jog", TROT[0], allure(3.8, *TROT, 0.17, 46, 74, -0.080, 0.030, 0.9 + math.pi, 16, 50, 64, 12, 0.014, -0.042), speed=3.8, steps=[0.0, 0.5])
cycle("run", COURSE[0], allure(5.6, *COURSE, 0.27, 48, 94, -0.075, 0.040, 0.9 + math.pi, 24, 62, 84, 15, 0.012, -0.05), speed=5.6, steps=[0.0, 0.5])


def accroupi_marche(f):
    p = avec(ACCROUPI)
    for c, d in (("g", 0.0), ("d", 0.5)):
        x, z, a, o = pas(f + d, 1.5, 0.72, 0.58, 0.26, 0.07, 34, repli=30)
        p |= {f"pied_{c}.x": x, f"pied_{c}.z": z, f"pied_{c}.pl": a, f"orteils_{c}.or": -o, f"pied_{c}.y": 0.02 if c == "g" else -0.02}
    a = TAU * f
    p["bassin.z"] += 0.012 * cos(2 * a - 2.4)
    p["bassin.y"] = 0.022 * sin(a)
    p["bassin.la"] = -8 * cos(a)
    p["torse.la"] = 13 * cos(a - 0.2)
    p["tete.la"] = -7 * cos(a - 0.2)
    p["bras_g.av"] += -14 * cos(a - 0.2)
    p["bras_d.av"] += 14 * cos(a - 0.2)
    p["sac.pl"] = 4 * cos(2 * a - 3)
    return p


ACCROUPI = {
    "bassin.z": -0.34, "bassin.x": -0.07, "bassin.pl": 26, "dos.pl": 14, "torse.pl": 12, "cou.pl": -14, "tete.pl": -28,
    "pied_g.x": 0.13, "pied_d.x": -0.14, "pied_g.y": 0.05, "pied_d.y": -0.05, "pied_g.la": 14, "pied_d.la": 20, "pied_d.pl": 26, "pied_d.z": 0.055, "orteils_d.or": 24,
    "genou_g.ec": 14, "genou_d.ec": 14,
    "bras_g.av": 42, "bras_d.av": 30, "bras_g.ec": 16, "bras_d.ec": 20, "bras_g.to": 24, "bras_d.to": 24, "avantbras_g.fl": 62, "avantbras_d.fl": 74, "main_g.pl": 18, "main_d.pl": 18,
}
if VRAI:
    # Les règles visent 0,95 m quand on se baisse : ce corps, au buste plus long, descend jusqu'aux talons.
    ACCROUPI |= {"bassin.z": -0.455, "bassin.x": -0.11, "bassin.pl": 30, "dos.pl": 20, "torse.pl": 18, "cou.pl": -12, "tete.pl": -44, "genou_g.ec": 22, "genou_d.ec": 22, "bras_g.ec": 26, "bras_d.ec": 28}
clip("crouch", 3.0, {0.0: {"tete.la": -18, "torse.la": -4}, 0.6: {"tete.la": -18, "torse.la": -4}, 1.5: {"tete.la": 22, "torse.la": 5}, 2.2: {"tete.la": 22, "torse.la": 5}}, ACCROUPI, boucle=True, ips=12, plus=souffle(1.5, 0.8))
cycle("crouch_walk", 0.72, accroupi_marche, speed=1.5, steps=[0.0, 0.5])

# Départ : le corps plonge avant que les pieds partent. Arrêt : les talons freinent, le buste rattrape.
clip("start", 0.24, {
    0.0: {},
    0.08: {"bassin.z": -0.13, "bassin.x": -0.03, "bassin.pl": 14, "torse.pl": 10, "bras_g.av": -30, "bras_d.av": 28, "avantbras_g.fl": 50, "avantbras_d.fl": 70, "pied_d.pl": 0, "pied_d.x": -0.05, "pied_d.z": 0.0},
    0.24: {"bassin.z": -0.07, "bassin.x": 0.05, "bassin.pl": 18, "torse.pl": 12, "bras_g.av": 46, "bras_d.av": -44, "avantbras_g.fl": 84, "avantbras_d.fl": 60, "pied_d.pl": 46, "pied_d.x": -0.26, "pied_d.z": 0.09, "tete.pl": -16},
} | {0.0: {k: GARDE.get(k, 0.0) for k in ("bassin.z", "bassin.x", "bassin.pl", "torse.pl", "bras_g.av", "bras_d.av", "avantbras_g.fl", "avantbras_d.fl", "pied_d.pl", "pied_d.x", "pied_d.z", "tete.pl")}}, GARDE)
ARRET = {"bassin.z": -0.15, "bassin.x": -0.12, "bassin.pl": -12, "torse.pl": -4, "tete.pl": 4, "pied_g.x": 0.26, "pied_g.pl": -16, "pied_g.z": 0.015, "pied_d.x": -0.02, "bras_g.av": 38, "bras_d.av": 22, "bras_g.ec": 42, "bras_d.ec": 46, "avantbras_g.fl": 40, "avantbras_d.fl": 44, "torse.la": 14}
clip("stop", 0.42, {
    0.0: ARRET,
    0.1: {"bassin.z": -0.19, "torse.pl": -8, "bassin.pl": -10},
    0.24: {"bassin.pl": 8, "torse.pl": 12, "bassin.x": -0.02, "pied_g.pl": 0, "pied_g.z": 0.0, "tete.pl": -10, "bras_g.ec": 24, "bras_d.ec": 26},
    0.42: {k: GARDE.get(k, 0.0) for k in ARRET},
}, GARDE)

# --- En l'air ------------------------------------------------------------------------------------------------

SAUT = {
    "bassin.z": 0.03, "bassin.pl": 10, "torse.pl": 4, "tete.pl": -12,
    "pied_g.x": 0.17, "pied_g.z": 0.32, "pied_g.pl": 18, "pied_d.x": -0.24, "pied_d.z": 0.17, "pied_d.pl": 52, "pied_g.la": 6, "pied_d.la": 8, "orteils_d.or": 0,
    "bras_g.av": -28, "bras_d.av": 96, "bras_g.ec": 40, "bras_d.ec": 26, "avantbras_g.fl": 46, "avantbras_d.fl": 58, "sac.pl": -8,
}
clip("jump", 0.32, {
    0.0: {"bassin.z": -0.13, "bassin.pl": 20, "torse.pl": 12, "tete.pl": -20, "bras_g.av": -42, "bras_d.av": -46, "avantbras_g.fl": 34, "avantbras_d.fl": 34, "pied_g.x": 0.04, "pied_g.z": 0.0, "pied_g.pl": 8, "pied_d.x": -0.08, "pied_d.z": 0.02, "pied_d.pl": 24, "bras_g.ec": 18, "bras_d.ec": 18, "sac.pl": 6},
    0.09: {"bassin.z": 0.03, "bassin.pl": 6, "torse.pl": -4, "pied_g.pl": 44, "pied_g.z": 0.08, "pied_d.pl": 58, "pied_d.z": 0.12, "bras_d.av": 60},
    0.32: SAUT,
}, GARDE, hold=True)
CHUTE = {
    "bassin.z": 0.0, "bassin.pl": 8, "torse.pl": 4, "tete.pl": 10, "pied_g.x": 0.12, "pied_g.z": 0.14, "pied_g.pl": 14, "pied_d.x": -0.12, "pied_d.z": 0.10, "pied_d.pl": 30,
    "bras_g.av": 26, "bras_d.av": 20, "bras_g.ec": 84, "bras_d.ec": 88, "avantbras_g.fl": 26, "avantbras_d.fl": 26, "main_g.pl": -14, "main_d.pl": -14, "sac.pl": -14,
}
clip("fall", 0.6, {0.0: {"bras_g.ec": 80, "bras_d.ec": 92, "pied_g.x": 0.14, "pied_d.x": -0.14, "torse.ro": 2}, 0.3: {"bras_g.ec": 94, "bras_d.ec": 80, "pied_g.x": 0.08, "pied_d.x": -0.08, "torse.ro": -2}}, CHUTE, boucle=True, ips=20)
CHOC = {"bassin.z": -0.27, "bassin.x": -0.05, "bassin.pl": 22, "torse.pl": 14, "tete.pl": -16, "pied_g.x": 0.08, "pied_d.x": -0.08, "pied_g.z": 0.0, "pied_d.z": 0.0, "pied_g.pl": 0, "pied_d.pl": 0, "bras_g.av": 10, "bras_d.av": 4, "bras_g.ec": 48, "bras_d.ec": 50, "avantbras_g.fl": 30, "avantbras_d.fl": 34, "genou_g.ec": 16, "genou_d.ec": 16, "sac.pl": 12, "dos.pl": 10}
clip("land", 0.36, {
    0.0: avec(CHOC, bassin__z=-0.06, bassin__pl=8, torse__pl=2, bras_g__ec=78, bras_d__ec=80, sac__pl=-10),
    0.08: CHOC,
    0.22: {"bassin.z": -0.05, "bassin.pl": 6, "torse.pl": 1, "bras_g.ec": 22, "bras_d.ec": 22, "sac.pl": -4},
    0.36: {k: GARDE.get(k, 0.0) for k in CHOC},
}, GARDE)

# --- Glissade : pieds devant, une main au sol. Moins de 0,9 m de haut. ------------------------------------------

GLISSE = {
    "bassin.z": -0.60, "bassin.x": -0.10, "bassin.pl": -30, "bassin.ro": 14, "bassin.la": 10, "dos.pl": -14, "torse.pl": -8, "torse.la": -12, "torse.ro": -8, "cou.pl": 18, "tete.pl": 30, "tete.la": 4,
    "cuisse_g.av": 66, "cuisse_g.ec": 4, "tibia_g.fl": 12, "pied_g.pl": -4,
    "cuisse_d.av": 100, "cuisse_d.ec": 20, "tibia_d.fl": 104, "pied_d.pl": 26,
    "bras_g.av": 62, "bras_g.ec": 28, "avantbras_g.fl": 38, "bras_d.av": -46, "bras_d.ec": 34, "avantbras_d.fl": 14, "main_d.pl": -40,
}


def frotte(t, p):
    p["bassin.z"] += 0.006 * sin(t * TAU / 0.1)
    p["torse.pl"] += 1.6 * sin(t * TAU / 0.2)
    p["bras_g.av"] += 7 * sin(t * TAU / 0.4)
    p["bras_g.ec"] += 5 * cos(t * TAU / 0.4)
    p["sac.pl"] = 4 * sin(t * TAU / 0.2 + 1)


if VRAI:
    # Membres plus longs : la main levée et le genou plié dépasseraient de la zone touchée.
    GLISSE |= {"cuisse_d.av": 60, "tibia_d.fl": 140, "cuisse_g.av": 64, "bras_g.av": 30, "bras_g.ec": 40}
clip("slide", 0.4, {}, GLISSE, boucle=True, plus=frotte, height=0.9)

# --- Gestes ----------------------------------------------------------------------------------------------------


def fouille(t, p):
    a = TAU * t / 0.5
    p["bras_g.av"] += 11 * sin(a)
    p["bras_d.av"] += 11 * sin(a + math.pi)
    p["avantbras_g.fl"] += 16 * sin(a - 0.6)
    p["avantbras_d.fl"] += 16 * sin(a - 0.6 + math.pi)
    p["main_g.la"] = 16 * sin(a * 2)
    p["main_d.la"] = -16 * sin(a * 2)
    p["torse.la"] += 5 * sin(a + math.pi)
    p["bassin.z"] += 0.008 * sin(a * 2)


clip("search", 2.0, {
    0.0: {"torse.la": 0, "torse.ro": 0, "tete.la": 0, "tete.pl": 16, "bassin.y": 0.0},
    0.5: {"torse.la": 12, "torse.ro": -5, "tete.la": 8, "bassin.y": 0.03},
    1.0: {"torse.la": 0, "tete.la": 0, "tete.pl": 16},
    # Un coup d'œil par-dessus l'épaule avant de reprendre.
    1.35: {"torse.la": -14, "torse.ro": 4, "tete.la": -52, "tete.pl": -6, "bassin.y": -0.025},
    1.62: {"torse.la": -12, "tete.la": -52, "tete.pl": -6},
}, avec(GARDE, bassin__pl=14, bassin__x=-0.07, bassin__z=-0.05, dos__pl=8, torse__pl=10, bras_g__av=52, bras_d__av=52, bras_g__ec=8, bras_d__ec=8, bras_g__to=16, bras_d__to=16, avantbras_g__fl=42, avantbras_d__fl=42, main_g__pl=20, main_d__pl=20), boucle=True, plus=fouille)

clip("throw", 0.62, {
    0.0: {"torse.la": 0, "torse.pl": 3, "bassin.la": 0, "bassin.x": 0, "bassin.z": -0.022, "bras_d.av": -2, "bras_d.ec": 13, "avantbras_d.fl": 28, "bras_g.av": 4, "bras_g.ec": 13, "avantbras_g.fl": 24, "pied_g.x": 0.045, "pied_g.z": 0, "pied_d.x": -0.05, "pied_d.pl": 0, "pied_d.z": 0, "main_d.pl": 8, "tete.la": 0},
    0.2: {"torse.la": -44, "torse.pl": -12, "bassin.la": -22, "bassin.x": -0.07, "bassin.z": -0.07, "bras_d.av": 96, "bras_d.ec": 74, "avantbras_d.fl": 112, "bras_g.av": 88, "bras_g.ec": 14, "avantbras_g.fl": 12, "pied_g.x": 0.1, "pied_g.z": 0.13, "main_d.pl": -30, "tete.la": 38},
    0.32: {"torse.la": 26, "torse.pl": 16, "bassin.la": 14, "bassin.x": 0.11, "bassin.z": -0.1, "bras_d.av": 122, "bras_d.ec": 20, "avantbras_d.fl": 18, "bras_g.av": -24, "avantbras_g.fl": 60, "pied_g.x": 0.31, "pied_g.z": 0, "pied_d.pl": 44, "pied_d.x": -0.14, "pied_d.z": 0.09, "main_d.pl": 34, "tete.la": -16},
    0.42: {"torse.la": 34, "torse.pl": 26, "bras_d.av": 34, "bras_d.ec": -8, "avantbras_d.fl": 22, "bassin.x": 0.13},
    0.62: {"torse.la": 0, "torse.pl": 3, "bassin.la": 0, "bassin.x": 0, "bassin.z": -0.022, "bras_d.av": -2, "bras_d.ec": 13, "avantbras_d.fl": 28, "bras_g.av": 4, "bras_g.ec": 13, "avantbras_g.fl": 24, "pied_g.x": 0.045, "pied_d.x": -0.05, "pied_d.pl": 0, "pied_d.z": 0, "main_d.pl": 8, "tete.la": 0},
}, GARDE, release=0.31)

VISE = avec(GARDE, bassin__la=12, torse__la=16, torse__pl=6, cou__la=-12, tete__la=-16, tete__pl=2, bras_d__av=88, bras_d__ec=-2, avantbras_d__fl=6, main_d__pl=0, bras_g__av=58, bras_g__ec=14, bras_g__to=34, avantbras_g__fl=58, pied_g__x=-0.13, pied_d__x=0.14, bassin__z=-0.06)
clip("aim", 2.0, {}, VISE, boucle=True, ips=12, plus=souffle(2.0, 0.6))
clip("shoot", 0.34, {
    0.0: {"bras_d.av": 88, "avantbras_d.fl": 6, "torse.pl": 6, "torse.la": 16, "main_d.ro": 0, "tete.pl": 2, "bassin.x": 0},
    0.05: {"bras_d.av": 98, "avantbras_d.fl": 20, "torse.pl": -2, "torse.la": 10, "main_d.ro": 14, "tete.pl": -4, "bassin.x": -0.025},
    0.14: {"bras_d.av": 93, "avantbras_d.fl": 12, "torse.pl": 2},
    0.34: {"bras_d.av": 88, "avantbras_d.fl": 6, "torse.pl": 6, "torse.la": 16, "main_d.ro": 0, "tete.pl": 2, "bassin.x": 0},
}, VISE, fire=0.0)

_G = {k: GARDE.get(k, 0.0) for k in ("bassin.x", "bassin.z", "bassin.pl", "torse.pl", "tete.pl", "bras_g.av", "bras_d.av", "bras_g.ec", "bras_d.ec", "avantbras_g.fl", "avantbras_d.fl", "pied_g.x", "pied_g.z", "pied_d.x", "pied_d.pl", "pied_d.z", "bras_g.to", "bras_d.to")}
clip("grab", 0.7, {
    0.0: _G,
    0.17: {"bassin.x": -0.09, "bassin.z": -0.12, "bassin.pl": 2, "torse.pl": -10, "tete.pl": 0, "bras_g.av": -24, "bras_d.av": -24, "bras_g.ec": 58, "bras_d.ec": 58, "avantbras_g.fl": 72, "avantbras_d.fl": 72, "pied_g.x": 0.08, "pied_g.z": 0.08},
    0.3: {"bassin.x": 0.2, "bassin.z": -0.17, "bassin.pl": 26, "torse.pl": 20, "tete.pl": -26, "bras_g.av": 94, "bras_d.av": 94, "bras_g.ec": 24, "bras_d.ec": 24, "avantbras_g.fl": 6, "avantbras_d.fl": 6, "pied_g.x": 0.42, "pied_g.z": 0.0, "pied_d.x": -0.16, "pied_d.pl": 48, "pied_d.z": 0.1},
    0.4: {"bras_g.ec": -14, "bras_d.ec": -14, "avantbras_g.fl": 58, "avantbras_d.fl": 58, "bras_g.to": 40, "bras_d.to": 40, "bassin.x": 0.2},
    0.52: {"bras_g.ec": -14, "bras_d.ec": -14, "bras_g.av": 70, "bras_d.av": 70, "avantbras_g.fl": 74, "avantbras_d.fl": 74},
    0.7: _G,
}, GARDE, contact=0.3)

# --- Ce qui arrive aux gens ----------------------------------------------------------------------------------------


def etourdi(t, p):
    a = TAU * t / 1.4
    p["tete.ro"] = 20 * sin(a)
    p["tete.pl"] = 12 + 16 * cos(a)
    p["torse.ro"] = 8 * sin(a - 0.5)
    p["torse.pl"] = 8 + 6 * cos(a - 0.5)
    p["bassin.y"] = 0.045 * sin(a - 0.9)
    p["bassin.x"] = 0.03 * cos(a - 0.9)
    p["bras_g.av"] = 14 + 14 * sin(a - 1.4)
    p["bras_d.av"] = 14 + 14 * sin(a - 2.2)
    p["avantbras_g.fl"] = 30 + 16 * sin(a - 2)
    p["avantbras_d.fl"] = 30 + 16 * sin(a - 2.8)
    p["sac.ro"] = 6 * sin(a - 1.4)


clip("stun", 1.4, {}, avec(GARDE, bassin__z=-0.1, pied_g__y=0.07, pied_d__y=-0.07, genou_g__ec=-14, genou_d__ec=-14, pied_g__la=-6, pied_d__la=-6, bras_g__ec=26, bras_d__ec=26), boucle=True, ips=20, plus=etourdi)

A_GENOUX = {
    "bassin.z": -0.385, "bassin.x": -0.02, "bassin.pl": 2, "torse.pl": 8, "tete.pl": 22,
    "bras_g.av": 0, "bras_d.av": 0, "bras_g.ec": 128, "bras_d.ec": 128, "bras_g.to": -90, "bras_d.to": -90, "avantbras_g.fl": 118, "avantbras_d.fl": 118,
    "pied_g.x": -0.33, "pied_d.x": -0.33, "pied_g.z": 0.045, "pied_d.z": 0.045, "pied_g.pl": 74, "pied_d.pl": 74, "pied_g.y": 0.05, "pied_d.y": -0.05, "orteils_g.or": 60, "orteils_d.or": 60,
}
clip("caught", 1.1, {
    0.0: {k: GARDE.get(k, 0.0) for k in A_GENOUX},
    0.12: {"bassin.z": -0.02, "bassin.x": -0.05, "torse.pl": -14, "tete.pl": -14, "bras_g.ec": 150, "bras_d.ec": 150, "bras_g.to": -60, "bras_d.to": -60, "avantbras_g.fl": 20, "avantbras_d.fl": 20, "pied_g.pl": 0, "pied_d.pl": 0},
    0.42: {"bassin.z": -0.03, "torse.pl": -6, "tete.pl": -8, "bras_g.ec": 146, "bras_d.ec": 146, "avantbras_g.fl": 24, "avantbras_d.fl": 24, "pied_g.pl": 0, "pied_d.pl": 0, "pied_g.x": 0.04, "pied_d.x": -0.04, "pied_g.z": 0, "pied_d.z": 0, "orteils_g.or": 0, "orteils_d.or": 0},
    0.72: A_GENOUX | {"bassin.z": -0.41, "torse.pl": 16, "tete.pl": 30},
    1.1: A_GENOUX,
}, GARDE, hold=True)


def victoire(f):
    a = TAU * f
    saut = max(0.0, sin(2 * a)) ** 0.8
    creux = max(0.0, -sin(2 * a))
    cote = 1 if f < 0.5 else -1
    p = avec(GARDE)
    p["bassin.z"] = -0.02 + 0.17 * saut - 0.13 * creux
    p["bassin.la"] = 16 * sin(a)
    p["torse.la"] = 10 * sin(a - 0.3)
    p["torse.pl"] = -6 * saut + 12 * creux
    p["tete.pl"] = -14 * saut + 4
    p["tete.ro"] = 10 * sin(a)
    for c, s in (("g", 1), ("d", -1)):
        k = 0.5 + 0.5 * s * sin(a + 0.4)
        p[f"bras_{c}.av"] = 60 + 105 * k
        p[f"bras_{c}.ec"] = 24
        p[f"avantbras_{c}.fl"] = 96 - 62 * k
        p[f"pied_{c}.z"] = 0.15 * saut + (0.13 * saut if s == cote else 0)
        p[f"pied_{c}.pl"] = 38 * saut + (24 * saut if s == cote else 0)
        p[f"pied_{c}.x"] = 0.02 - (0.16 * saut if s == cote else 0)
        p[f"pied_{c}.y"] = 0.05 * s
    p["sac.pl"] = -10 * saut + 8 * creux
    return p


cycle("win", 1.3, victoire)


def defaite(t, p):
    p["tete.la"] = 15 * sin(TAU * t / 0.8) * (1 if t < 1.6 else max(0, 1 - (t - 1.6) / 0.3))


clip("lose", 3.2, {
    0.0: {"torse.pl": 20, "tete.pl": 24, "bassin.z": -0.05, "bras_g.av": 8, "bras_d.av": 8, "epaule_g.ec": -6, "epaule_d.ec": -6, "pied_d.x": -0.05, "pied_d.z": 0, "pied_d.pl": 0},
    1.7: {"torse.pl": 20, "tete.pl": 24, "epaule_g.ec": -6, "epaule_d.ec": -6, "pied_d.x": -0.05, "pied_d.z": 0, "pied_d.pl": 0},
    2.0: {"torse.pl": 6, "tete.pl": -10, "epaule_g.ec": 12, "epaule_d.ec": 12, "pied_d.x": -0.2, "pied_d.z": 0.1, "pied_d.pl": 34},
    2.22: {"pied_d.x": 0.26, "pied_d.z": 0.08, "pied_d.pl": -10, "torse.pl": 10},
    2.55: {"torse.pl": 24, "tete.pl": 28, "epaule_g.ec": -8, "epaule_d.ec": -8, "pied_d.x": -0.05, "pied_d.z": 0, "pied_d.pl": 0},
}, avec(GARDE, bras_g__ec=7, bras_d__ec=7, avantbras_g__fl=12, avantbras_d__fl=12, dos__pl=10), boucle=True, ips=20, plus=defaite)

# --- En plus du cahier : porter, se déguiser, guetter -----------------------------------------------------------------

clip("carry", 2.0, {}, avec(GARDE, torse__pl=-5, bras_g__av=58, bras_d__av=58, bras_g__ec=16, bras_d__ec=16, bras_g__to=20, bras_d__to=20, avantbras_g__fl=42, avantbras_d__fl=42, main_g__pl=26, main_d__pl=26), boucle=True, ips=12, plus=souffle(2.0, 0.7), layer="haut")

# Replié sous un objet : genoux contre la poitrine, tête rentrée.
CACHE = {
    "bassin.z": -0.52, "bassin.x": -0.08, "bassin.pl": 22, "dos.pl": 26, "torse.pl": 26, "cou.pl": 14, "tete.pl": 14,
    "pied_g.x": 0.06, "pied_d.x": 0.0, "pied_g.y": 0.03, "pied_d.y": -0.03, "genou_g.ec": 22, "genou_d.ec": 22, "pied_g.pl": 12, "pied_d.pl": 16, "pied_g.z": 0.02, "pied_d.z": 0.03, "orteils_g.or": 12, "orteils_d.or": 16,
    "bras_g.av": 66, "bras_d.av": 66, "bras_g.ec": 10, "bras_d.ec": 10, "bras_g.to": 40, "bras_d.to": 40, "avantbras_g.fl": 92, "avantbras_d.fl": 92,
}
clip("hide", 2.4, {}, CACHE, boucle=True, ips=10, plus=souffle(2.4, 0.7))
_C = {k: GARDE.get(k, 0.0) for k in CACHE}
clip("disguise", 0.42, {
    0.0: _C,
    # Les bras montent chercher l'objet, le tirent sur la tête, puis le corps se range dessous.
    0.13: {"bras_g.av": 150, "bras_d.av": 150, "bras_g.ec": 22, "bras_d.ec": 22, "bras_g.to": 10, "bras_d.to": 10, "avantbras_g.fl": 22, "avantbras_d.fl": 22, "torse.pl": -8, "tete.pl": -18, "bassin.z": 0.0},
    0.27: {"bras_g.av": 116, "bras_d.av": 116, "avantbras_g.fl": 64, "avantbras_d.fl": 64, "bassin.z": -0.3},
    0.42: CACHE,
}, GARDE, hold=True, cover=0.2)
clip("reveal", 0.44, {
    0.0: CACHE,
    0.16: {"bassin.z": 0.03, "bassin.pl": -2, "dos.pl": -4, "torse.pl": -14, "cou.pl": -4, "tete.pl": -14, "bras_g.av": 128, "bras_d.av": 128, "bras_g.ec": 62, "bras_d.ec": 62, "bras_g.to": 0, "bras_d.to": 0, "avantbras_g.fl": 16, "avantbras_d.fl": 16, "pied_g.pl": 24, "pied_d.pl": 24, "pied_g.z": 0.05, "pied_d.z": 0.05, "pied_g.x": 0.05, "pied_d.x": -0.05},
    0.44: _C,
}, GARDE, uncover=0.08)

# Vigile : la lampe balaie. `torch` : la lampe tenue devant pendant la marche (haut du corps seulement).
LAMPE = avec(GARDE, bras_g__av=52, bras_g__ec=10, bras_g__to=10, avantbras_g__fl=44, main_g__pl=0, torse__pl=2)
clip("torch", 2.0, {}, LAMPE, boucle=True, ips=12, plus=souffle(2.0, 0.7), layer="haut")
clip("lookout", 3.6, {
    0.0: {"torse.la": 0, "tete.la": 0, "bassin.la": 0, "bras_g.ec": 10, "torse.pl": 2},
    0.9: {"torse.la": 26, "tete.la": 24, "bassin.la": 8, "bras_g.ec": 26, "torse.pl": 8},
    1.4: {"torse.la": 26, "tete.la": 24, "bassin.la": 8, "bras_g.ec": 26, "torse.pl": 8},
    2.5: {"torse.la": -30, "tete.la": -26, "bassin.la": -8, "bras_g.ec": -4, "torse.pl": 8},
    3.0: {"torse.la": -30, "tete.la": -26, "bassin.la": -8, "bras_g.ec": -4, "torse.pl": 8},
}, LAMPE, boucle=True, ips=12, plus=souffle(1.8, 0.7))

# --- Les classes : armes tenues, tirs, rechargements ------------------------------------------------------------------
# `bras` : bras menés par le geste (g, d) ; `aplomb` : le buste garde son orientation et suit la visée, quoi que fassent
# les jambes. Une arme tenue pointe donc toujours là où regarde le joueur, et sa lampe avec elle.

LONG = avec(GARDE, bassin__la=-10, torse__la=-34, torse__pl=4, cou__la=16, tete__la=24, tete__pl=0, tete__ro=6, pied_g__x=0.12, pied_d__x=-0.12, bassin__z=-0.045,
            poing__x=0.17, poing__y=-0.125, poing__z=1.095, canon__la=0, canon__mo=0, canon__ro=0, appui__x=0.255, appui__y=0, appui__z=0.028)
COURT = avec(GARDE, bassin__la=-8, torse__la=-24, torse__pl=7, cou__la=12, tete__la=16, tete__pl=-4, pied_g__x=0.11, pied_d__x=-0.11, pied_g__y=0.07, pied_d__y=-0.07, bassin__z=-0.07,
             poing__x=0.235, poing__y=-0.145, poing__z=1.060, canon__la=0, canon__mo=0, canon__ro=0, appui__x=0.140, appui__y=0, appui__z=-0.050)
PISTOLET = avec(GARDE, bassin__la=4, torse__la=14, torse__pl=5, cou__la=-6, tete__la=-10, tete__pl=0, poing__x=0.350, poing__y=-0.085, poing__z=1.165, canon__la=0, canon__mo=0, canon__ro=0, bras_g__av=10, avantbras_g__fl=42)


def arme(nom, d, cles, base, bras="gd", boucle=False, **k):
    clip(nom, d, cles, base, boucle=boucle, bras=bras, aplomb=True, **k)


def respire(d, k=1.0):
    def f(t, p):
        a = TAU * t / d
        p["poing.z"] += 0.006 * k * sin(a)
        p["canon.mo"] += 0.7 * k * sin(a - 0.5)
        p["torse.pl"] -= 1.0 * k * sin(a)

    return f


def ballant(k=1.0):
    """L'arme suit le pas, avec un temps de retard. Ces clips avancent avec la foulée, pas avec l'horloge."""
    def f(t, p):
        a = TAU * t / 0.5
        p["poing.z"] += 0.011 * k * cos(2 * a - 0.9)
        p["poing.y"] += 0.010 * k * sin(a - 0.6)
        p["poing.x"] += 0.006 * k * sin(2 * a)
        p["canon.mo"] += 1.6 * k * cos(2 * a - 1.6)
        p["canon.ro"] += 3.0 * k * sin(a - 0.8)
        p["torse.la"] += 3.0 * k * cos(a)

    return f


for nom, base, course in (("long", LONG, {"poing.x": 0.135, "poing.z": 1.03, "torse.pl": 14, "tete.pl": -10}), ("court", COURT, {"poing.x": 0.225, "poing.z": 1.02, "torse.pl": 16, "tete.pl": -12}), ("pistolet", PISTOLET, {"poing.x": 0.270, "poing.z": 1.08, "torse.pl": 12, "tete.pl": -8})):
    b = "d" if nom == "pistolet" else "gd"
    arme(f"{nom}_tenu", 2.4, {}, base, b, boucle=True, ips=10, plus=respire(2.4))
    arme(f"{nom}_marche", 0.5, {}, base, b, boucle=True, ips=24, plus=ballant(0.7), pas=True)
    arme(f"{nom}_course", 0.5, {}, avec(base, course), b, boucle=True, ips=24, plus=ballant(1.5), pas=True)

_p = lambda b, *ks: {k: b.get(k, 0.0) for k in ks}
_l = _p(LONG, "poing.x", "poing.z", "canon.mo", "canon.ro", "torse.pl", "torse.la", "tete.pl", "bassin.x")
arme("long_tir", 0.36, {
    0.0: _l,
    0.035: {"poing.x": 0.095, "poing.z": 1.115, "canon.mo": 9, "canon.ro": -5, "torse.pl": -5, "torse.la": -42, "tete.pl": -5, "bassin.x": -0.02},
    0.15: {"poing.x": 0.155, "poing.z": 1.100, "canon.mo": 2.5, "torse.pl": 1, "torse.la": -35},
    0.36: _l,
}, LONG, fire=0.0)
_c = _p(COURT, "poing.x", "poing.z", "canon.mo", "canon.ro", "torse.pl", "torse.la", "tete.pl", "bassin.x", "bassin.z")
arme("court_tir", 0.5, {
    0.0: _c,
    0.045: {"poing.x": 0.125, "poing.z": 1.125, "canon.mo": 26, "canon.ro": -10, "torse.pl": -15, "torse.la": -40, "tete.pl": -10, "bassin.x": -0.05, "bassin.z": -0.10},
    0.16: {"poing.x": 0.190, "poing.z": 1.085, "canon.mo": 10, "torse.pl": -3, "torse.la": -29},
    0.30: {"poing.x": 0.245, "poing.z": 1.045, "canon.mo": -3, "torse.pl": 10},
    0.5: _c,
}, COURT, fire=0.0)
_s = _p(PISTOLET, "poing.x", "poing.z", "canon.mo", "torse.pl", "torse.la", "tete.pl")
arme("pistolet_tir", 0.24, {
    0.0: _s,
    0.035: {"poing.x": 0.300, "poing.z": 1.195, "canon.mo": 21, "torse.pl": 0, "torse.la": 8, "tete.pl": -3},
    0.12: {"poing.x": 0.338, "poing.z": 1.175, "canon.mo": 6, "torse.pl": 4},
    0.24: _s,
}, PISTOLET, "d", fire=0.0)

# Rechargement, 1,4 s : l'arme bascule, la main gauche va à la ceinture, revient, enclenche d'un coup sec.
_L = {"libre.k": 0.0, "libre.x": 0.30, "libre.y": 0.02, "libre.z": 1.05, **_l, "poing.y": -0.125, "canon.la": 0}
arme("long_recharge", 1.4, {
    0.0: _L,
    0.18: {"canon.ro": 24, "canon.mo": 16, "canon.la": 8, "poing.x": 0.15, "poing.z": 1.08, "libre.k": 0.4, "tete.pl": 14},
    0.42: {"libre.k": 1.0, "libre.x": 0.150, "libre.y": 0.125, "libre.z": 0.900, "torse.la": -28},
    0.56: {"libre.k": 1.0, "libre.x": 0.150, "libre.y": 0.125, "libre.z": 0.890},
    0.86: {"libre.k": 1.0, "libre.x": 0.285, "libre.y": -0.060, "libre.z": 1.000, "torse.la": -36},
    0.96: {"libre.k": 1.0, "libre.x": 0.285, "libre.y": -0.070, "libre.z": 1.075, "canon.mo": 21, "poing.z": 1.105, "canon.ro": 20, "tete.pl": 12},
    1.18: {"libre.k": 0.0, "canon.ro": -4, "canon.mo": -3, "canon.la": 0, "poing.x": 0.18, "poing.z": 1.085, "tete.pl": 0},
    1.4: _L,
}, LONG, loaded=0.96)
_C = {"libre.k": 0.0, "libre.x": 0.32, "libre.y": 0.05, "libre.z": 1.0, **_c, "poing.y": -0.145, "canon.la": 0}
arme("court_recharge", 1.4, {
    0.0: _C,
    0.20: {"canon.mo": 34, "canon.ro": 16, "poing.x": 0.215, "poing.z": 1.02, "libre.k": 0.5, "tete.pl": 12},
    0.44: {"libre.k": 1.0, "libre.x": 0.170, "libre.y": 0.200, "libre.z": 0.900},
    0.58: {"libre.k": 1.0, "libre.x": 0.170, "libre.y": 0.200, "libre.z": 0.890},
    0.86: {"libre.k": 1.0, "libre.x": 0.350, "libre.y": -0.050, "libre.z": 1.040},
    0.96: {"libre.k": 1.0, "libre.x": 0.330, "libre.y": -0.080, "libre.z": 1.105, "canon.mo": 40, "torse.pl": 0},
    1.18: {"libre.k": 0.0, "canon.mo": -5, "canon.ro": -4, "poing.x": 0.25, "poing.z": 1.035, "torse.pl": 11, "tete.pl": -4},
    1.4: _C,
}, COURT, loaded=0.96)
# Au pistolet, la main gauche ne tient pas l'arme : elle ne fait que recharger.
_P = {"libre.k": 1.0, "libre.x": 0.10, "libre.y": 0.24, "libre.z": 0.93, **_s, "poing.y": -0.085, "canon.la": 0, "canon.ro": 0}
arme("pistolet_recharge", 1.4, {
    0.0: _P,
    0.18: {"poing.x": 0.250, "poing.y": -0.040, "poing.z": 1.120, "canon.mo": 42, "canon.la": 26, "canon.ro": -18, "tete.pl": 14},
    0.44: {"libre.x": 0.060, "libre.y": 0.225, "libre.z": 0.905},
    0.56: {"libre.x": 0.060, "libre.y": 0.225, "libre.z": 0.900},
    0.84: {"libre.x": 0.255, "libre.y": 0.035, "libre.z": 1.120, "poing.x": 0.250, "canon.mo": 42},
    0.95: {"libre.x": 0.250, "libre.y": 0.010, "libre.z": 1.155, "poing.z": 1.135, "canon.mo": 47, "canon.la": 26, "canon.ro": -18, "poing.y": -0.040, "tete.pl": 12},
    1.18: {"libre.x": 0.140, "libre.y": 0.200, "libre.z": 0.980, "canon.mo": -4, "canon.la": 0, "canon.ro": 0, "poing.x": 0.36, "poing.y": -0.085, "poing.z": 1.155},
    1.4: _P,
}, avec(PISTOLET, appui__x=0.0, appui__y=0.0, appui__z=0.0), loaded=0.95)

# --- Pouvoirs et coups --------------------------------------------------------------------------------------------------

_g = _p(GARDE, "torse.la", "torse.pl", "tete.la", "tete.pl", "bras_d.av", "bras_d.ec", "bras_d.to", "avantbras_d.fl", "main_d.ro", "bassin.x")
arme("matraque_coup", 0.35, {
    0.0: _g,
    0.09: {"torse.la": -34, "torse.pl": -8, "tete.la": 22, "bras_d.av": 148, "bras_d.ec": 34, "bras_d.to": 0, "avantbras_d.fl": 96, "main_d.ro": 18, "bassin.x": -0.02},
    0.16: {"torse.la": 26, "torse.pl": 20, "tete.la": -16, "tete.pl": -14, "bras_d.av": 74, "bras_d.ec": 0, "bras_d.to": 20, "avantbras_d.fl": 14, "main_d.ro": -34, "bassin.x": 0.05},
    0.22: {"torse.la": 34, "torse.pl": 24, "bras_d.av": 40, "bras_d.ec": -8, "avantbras_d.fl": 26, "main_d.ro": -20},
    0.35: _g,
}, GARDE, "d", hit=0.14)
_i = _p(PISTOLET, "torse.la", "torse.pl", "torse.ro", "tete.pl", "poing.x", "poing.z", "canon.mo", "bras_g.av", "bras_g.ec", "bras_g.to", "avantbras_g.fl", "main_g.pl")
arme("impulsion", 0.4, {
    0.0: _i,
    0.08: {"bras_g.av": 60, "bras_g.ec": 26, "avantbras_g.fl": 126, "torse.pl": 12, "torse.la": 4, "tete.pl": 2, "poing.x": 0.26, "poing.z": 1.02},
    0.18: {"bras_g.av": 168, "bras_g.ec": 8, "bras_g.to": 0, "avantbras_g.fl": 6, "torse.pl": -8, "torse.ro": 6, "torse.la": -8, "tete.pl": -20, "main_g.pl": 0, "poing.x": 0.24, "poing.z": 0.98, "canon.mo": -24},
    0.27: {"bras_g.av": 166, "bras_g.ec": 10, "avantbras_g.fl": 10, "torse.pl": -7, "torse.ro": 6, "tete.pl": -18},
    0.4: _i,
}, PISTOLET, pulse=0.18)


def fonce(f):
    p = allure(7.0, *CHARGE, 0.23, 48, 84, -0.115, 0.030, 0.9 + math.pi, 44, 30, 70, 9, 0.014, -0.02)(f)
    a = TAU * f
    # Épaule droite en avant, tête rentrée derrière elle, l'arme serrée contre le ventre.
    p["torse.la"] = 40 + 5 * cos(a)
    p["torse.pl"] = 22 + 3 * cos(2 * a)
    p["bassin.la"] += 8
    p["cou.la"], p["tete.la"], p["tete.pl"], p["tete.ro"] = -18, -22, -24, -8
    p["epaule_d.av"] = 14
    p |= {"poing.x": 0.300, "poing.y": 0.020, "poing.z": 0.905 + 0.012 * cos(2 * a), "canon.la": 62, "canon.mo": -14, "canon.ro": 0}
    return p


cycle("charge", CHARGE[0], fonce, speed=7.0, steps=[0.0, 0.5])

# --- Assommé : on tombe, on reste, on se relève -----------------------------------------------------------------------------

LIBRE = {"cuisse_g.av": 20, "cuisse_d.av": -6, "cuisse_g.ec": 4, "cuisse_d.ec": 4, "tibia_g.fl": 26, "tibia_d.fl": 20, "pied_g.pl": 0, "pied_d.pl": 0}
SUR_LE_DOS = {
    "bassin.z": -0.655, "bassin.x": -0.22, "bassin.pl": -87, "bassin.la": 6, "dos.pl": 0, "torse.pl": 2, "torse.la": 8, "cou.pl": 4, "tete.pl": 8, "tete.la": 24, "jambes.k": 1,
    "cuisse_g.av": 46, "cuisse_g.ec": 14, "tibia_g.fl": 92, "pied_g.pl": 30, "cuisse_d.av": 5, "cuisse_d.ec": 16, "tibia_d.fl": 8, "pied_d.pl": 18,
    "bras_g.av": 6, "bras_g.ec": 88, "bras_g.to": 0, "avantbras_g.fl": 34, "bras_d.av": 6, "bras_d.ec": 70, "bras_d.to": 0, "avantbras_d.fl": 16, "main_g.pl": 14, "main_d.pl": 10,
}
SUR_LE_VENTRE = {
    "bassin.z": -0.635, "bassin.x": 0.20, "bassin.pl": 88, "bassin.la": -6, "dos.pl": -2, "torse.pl": -2, "torse.la": -5, "cou.pl": -4, "cou.la": 16, "tete.pl": -4, "tete.la": 62, "jambes.k": 1,
    "cuisse_g.av": -2, "cuisse_g.ec": 20, "tibia_g.fl": 30, "pied_g.pl": 56, "cuisse_d.av": -2, "cuisse_d.ec": 8, "tibia_d.fl": 6, "pied_d.pl": 62,
    "bras_g.av": 8, "bras_g.ec": 118, "bras_g.to": 0, "avantbras_g.fl": 26, "bras_d.av": 8, "bras_d.ec": 58, "bras_d.to": 0, "avantbras_d.fl": 20, "main_g.pl": 0, "main_d.pl": 0,
}
_debout = {k: LIBRE.get(k, GARDE.get(k, 0.0)) for k in SUR_LE_DOS} | {"jambes.k": 0}
clip("tombe_arriere", 0.7, {
    0.0: _debout,
    # Le choc à la tête, les genoux lâchent, le bassin touche, puis le dos et les bras.
    0.09: {"tete.pl": -26, "torse.pl": -16, "bassin.pl": -4, "bassin.x": -0.03, "bassin.z": -0.05, "bras_g.av": 40, "bras_d.av": 46, "bras_g.ec": 46, "bras_d.ec": 44, "jambes.k": 0},
    0.26: {"bassin.pl": -34, "bassin.x": -0.17, "bassin.z": -0.34, "torse.pl": -4, "tete.pl": 16, "jambes.k": 0.75, "bras_g.av": 74, "bras_d.av": 78, "cuisse_g.av": 66, "cuisse_d.av": 58, "tibia_g.fl": 70, "tibia_d.fl": 56},
    0.42: {"bassin.pl": -78, "bassin.z": -0.660, "bassin.x": -0.22, "jambes.k": 1, "cuisse_g.av": 82, "cuisse_d.av": 60, "tibia_g.fl": 80, "tibia_d.fl": 40, "tete.pl": 20, "bras_g.av": 56, "bras_d.av": 50},
    0.52: {"bassin.pl": -88, "bassin.z": -0.645, "tete.pl": -2, "torse.pl": 0, "bras_g.av": 8, "bras_d.av": 4, "cuisse_g.av": 60, "cuisse_d.av": 26, "tibia_g.fl": 96},
    0.7: SUR_LE_DOS,
}, GARDE, hold=True)
clip("tombe_avant", 0.7, {
    0.0: {k: _debout.get(k, GARDE.get(k, 0.0)) for k in SUR_LE_VENTRE},
    0.09: {"tete.pl": 30, "tete.la": 6, "torse.pl": 18, "bassin.pl": 8, "bassin.x": 0.03, "bassin.z": -0.07, "bras_g.av": -24, "bras_d.av": -28, "bras_g.ec": 30, "bras_d.ec": 30, "jambes.k": 0, "pied_g.pl": 6, "pied_d.pl": 6, "pied_g.z": 0.012, "pied_d.z": 0.012},
    0.20: {"pied_g.pl": 66, "pied_d.pl": 66, "pied_g.z": 0.085, "pied_d.z": 0.085},
    0.28: {"bassin.pl": 38, "bassin.x": 0.13, "bassin.z": -0.33, "torse.pl": 6, "jambes.k": 0.7, "cuisse_g.av": 24, "cuisse_d.av": 10, "tibia_g.fl": 86, "tibia_d.fl": 80, "bras_g.av": 50, "bras_d.av": 40, "tete.la": 26, "tete.pl": 6},
    0.44: {"bassin.pl": 80, "bassin.z": -0.615, "bassin.x": 0.19, "jambes.k": 1, "cuisse_g.av": -6, "cuisse_d.av": -12, "tibia_g.fl": 48, "tibia_d.fl": 34, "bras_g.av": 24, "bras_d.av": 20, "tete.la": 58, "torse.pl": -8},
    0.54: {"bassin.pl": 88, "bassin.z": -0.630, "torse.pl": 0, "tibia_g.fl": 58, "tibia_d.fl": 30},
    0.7: SUR_LE_VENTRE,
}, GARDE, hold=True)
_leve = {k: GARDE.get(k, 0.0) for k in SUR_LE_DOS} | {"jambes.k": 0, **{k: LIBRE[k] for k in LIBRE if not k.startswith("pied")}}
clip("releve_arriere", 0.6, {
    0.0: SUR_LE_DOS,
    0.18: {"bassin.pl": -38, "bassin.z": -0.555, "bassin.x": -0.20, "torse.pl": 26, "dos.pl": 14, "tete.pl": 10, "tete.la": 0, "cuisse_g.av": 92, "tibia_g.fl": 118, "cuisse_d.av": 80, "tibia_d.fl": 112, "bras_g.ec": 34, "bras_d.ec": 34, "bras_g.av": 30, "bras_d.av": -30, "jambes.k": 1},
    0.25: {"bassin.z": -0.43},
    0.30: {"jambes.k": 0},
    0.36: {"bassin.pl": 24, "bassin.z": -0.36, "bassin.x": -0.07, "torse.pl": 18, "dos.pl": 10, "tete.pl": -16, "jambes.k": 0, "bras_g.av": 40, "bras_d.av": 16, "bras_g.ec": 22, "bras_d.ec": 26},
    0.6: _leve,
}, GARDE)
clip("releve_avant", 0.6, {
    0.0: SUR_LE_VENTRE,
    0.16: {"bassin.pl": 66, "bassin.z": -0.425, "bassin.x": 0.10, "torse.pl": -12, "tete.la": 10, "tete.pl": -26, "cou.la": 0, "bras_g.av": 62, "bras_d.av": 62, "bras_g.ec": 26, "bras_d.ec": 26, "avantbras_g.fl": 30, "avantbras_d.fl": 30, "cuisse_g.av": 60, "tibia_g.fl": 92, "cuisse_d.av": 10, "tibia_d.fl": 50, "jambes.k": 0.9, "pied_g.pl": 66, "pied_d.pl": 66, "pied_g.z": 0.085, "pied_d.z": 0.085},
    0.30: {"pied_g.pl": 24, "pied_d.pl": 30, "pied_g.z": 0.06, "pied_d.z": 0.06},
    0.42: {"pied_g.z": 0.0, "pied_d.z": 0.0},
    0.36: {"bassin.pl": 32, "bassin.z": -0.32, "bassin.x": -0.02, "torse.pl": 16, "tete.pl": -22, "tete.la": 0, "jambes.k": 0, "bras_g.av": 34, "bras_d.av": 28, "bras_g.ec": 20, "bras_d.ec": 22},
    0.6: {k: _leve.get(k, GARDE.get(k, 0.0)) for k in SUR_LE_VENTRE},
}, GARDE)

# --- Passages : ramper, enjamber, se hisser, grimper --------------------------------------------------------------------
# Les règles déplacent le corps ; ces clips le suivent. `enjambe`, `agrippe` et `hisse` ne se jouent pas à l'horloge : leur phase vient
# de la hauteur du bord par rapport aux pieds (docs/MODELES.md). `range` : l'arme quitte les mains.

pose = lambda c, x, y, z, k=1, la=0, le=0, coude=0: {f"pose_{c}.x": x, f"pose_{c}.y": y, f"pose_{c}.z": z, f"pose_{c}.k": k, f"pose_{c}.la": la, f"pose_{c}.le": le, f"pose_{c}.coude": coude}
jambe = lambda c, av, fl, ec=0, pl=0: {f"cuisse_{c}.av": av, f"tibia_{c}.fl": fl, f"cuisse_{c}.ec": ec, f"pied_{c}.pl": pl}


def rampe(f):
    """À quatre pattes, ventre bas : main gauche avec genou droit. Mains et genoux restent sur place pendant l'appui."""
    a = TAU * f
    p = {"jambes.k": 1, "bassin.z": -0.455 + 0.010 * cos(2 * a), "bassin.x": -0.20, "bassin.pl": 80, "bassin.la": 7 * sin(a), "bassin.ro": 5 * cos(a), "bassin.y": 0.018 * cos(a),
         "dos.pl": 4, "torse.pl": -2, "torse.la": -11 * sin(a), "torse.ro": -5 * cos(a), "cou.pl": -16, "tete.pl": -30, "tete.la": 5 * sin(a), "sac.pl": 3 * cos(2 * a)}
    demi = 1.8 * 0.5 * 0.5 / 2
    for c, s, d in (("g", 1, 0.0), ("d", -1, 0.5)):
        u = (f + d) % 1
        x, h = (demi - 2 * demi * u / 0.5, 0.0) if u < 0.5 else (-demi + 2 * demi * (lambda t: t * t * (3 - 2 * t))((u - 0.5) / 0.5), 0.085 * sin(math.pi * (u - 0.5) / 0.5))
        p |= pose(c, 0.235 + x, 0.200 * s, 0.004 + h, 1, 10, 8 * h / 0.085)
        # Le genou opposé avance avec la main. La cuisse s'écarte juste assez pour qu'il reste à terre, sans s'y enfoncer.
        o = "d" if c == "g" else "g"
        phi = math.asin(max(-0.47, min(0.47, x * 0.78 / 0.37)))
        ec = math.degrees(math.acos(min(1.0, 0.318 / (0.37 * cos(phi)))))
        phi = math.degrees(phi)
        p |= jambe(o, 80 + phi + 8 * h / 0.085, phi + 107 - 6 * h / 0.085, ec, 48)
    return p


cycle("rampe", 0.5, rampe, ips=40, speed=1.8, height=0.95, range=True)

# Enjamber, main gauche posée. Phase 0 à 0,5 : le bord descend de 1,15 m au niveau des pieds ; 0,5 à 1 : on passe et on retombe.
T = 0.45
clip("enjambe", T, {
    0.0: {"bassin.z": -0.07, "bassin.x": 0.0, "bassin.pl": 12, "bassin.ro": 0, "bassin.la": -8, "torse.pl": 12, "torse.la": -18, "torse.ro": -4, "tete.pl": -14, "tete.la": 14,
          **jambe("d", 2, 10, 2, 28), **jambe("g", 78, 86, 2, 20), "bras_d.av": -40, "bras_d.ec": 34, "avantbras_d.fl": 50, **pose("g", 0.41, 0.20, 1.15, 1, 18, 0, 0.3)},
    0.25 * T: {"bassin.z": -0.035, "bassin.x": -0.02, "bassin.pl": 30, "bassin.ro": -12, "bassin.la": -14, "torse.pl": 20, "torse.la": -14, "torse.ro": -12, "tete.pl": -26, "tete.la": 14,
               **jambe("d", 62, 88, 26, 30), **jambe("g", 104, 112, 6, 24), "bras_d.av": -10, "bras_d.ec": 62, "avantbras_d.fl": 46, **pose("g", 0.27, 0.25, 0.575, 1, 20, 0, 0.2)},
    0.42 * T: {"bassin.z": -0.30, "bassin.pl": 38, "bassin.ro": -26},
    0.50 * T: {"bassin.z": -0.43, "bassin.x": -0.10, "bassin.pl": 42, "bassin.ro": -28, "bassin.la": -12, "torse.pl": 27, "torse.la": -10, "torse.ro": -19, "tete.pl": -34, "tete.la": 12,
               **jambe("d", 116, 104, 40, 4), **jambe("g", 126, 136, 4, -20), "bras_d.av": 26, "bras_d.ec": 78, "avantbras_d.fl": 34, **pose("g", 0.09, 0.30, 0.0, 1, 24, 0, 0.1)},
    0.62 * T: {"bassin.z": -0.44, "bassin.pl": 42, "bassin.ro": -28, "torse.pl": 28, "torse.ro": -20},
    0.72 * T: {"bassin.z": -0.35, "bassin.x": -0.12, "bassin.pl": 30, "bassin.ro": -20, "bassin.la": -4, "torse.pl": 22, "torse.la": -4, "torse.ro": -12, "tete.pl": -20, "tete.la": 2,
               **jambe("d", 112, 74, 24, -6), **jambe("g", 120, 118, 2, -16), "bras_d.av": 40, "bras_d.ec": 60, **pose("g", -0.13, 0.30, 0.0, 1, 24, 0, 0)},
    0.78 * T: {"pose_g.k": 0, "pose_g.x": -0.24, "pose_g.z": 0.10},
    0.86 * T: {"bassin.z": -0.07, "bassin.pl": 10, "bassin.ro": -4, "torse.pl": 10, "torse.la": 10, **jambe("d", 52, 24, 6, -8), **jambe("g", 62, 78, 2, 20), "bras_d.av": 34, "bras_d.ec": 44},
    1.0 * T: {"bassin.z": -0.035, "bassin.x": 0.0, "bassin.pl": 14, "bassin.ro": 0, "bassin.la": 8, "torse.pl": 12, "torse.la": 16, "torse.ro": 0, "tete.pl": -14, "tete.la": -10,
              **jambe("d", 34, 40, 2, 2), **jambe("g", 38, 92, 2, 34), "bras_d.av": 24, "bras_d.ec": 26, "avantbras_d.fl": 56},
}, avec(GARDE, **{"jambes__k": 1, "bras_g__av": -8, "bras_g__ec": 34, "avantbras_g__fl": 40}), ips=60, height=1.15)

# Se hisser. Phase 0 à 1 : le bord descend de 1,62 m (bras tendus) au niveau des pieds.
HAUT = 1.60
ph = lambda k: (1 - k / HAUT) * 0.38
_a = 0.335
PENDU = {"bassin.z": 0.0, "bassin.x": 0.02, "bassin.pl": -2, "bassin.ro": 0, "bassin.la": 0, "dos.pl": 0, "torse.pl": 5, "torse.la": 0, "torse.ro": 0, "cou.pl": -8, "tete.pl": -16, "epaule_g.ec": 24, "epaule_d.ec": 24,
         **jambe("g", 26, 48, 4, 26), **jambe("d", 6, 30, 4, 34), **pose("g", _a, 0.200, HAUT, 1, 0, 58, 0.4), **pose("d", _a, -0.200, HAUT, 1, 0, 58, 0.4)}
clip("agrippe", 0.12, {0.0: {**PENDU, "bassin.z": -0.08, "bassin.pl": 6, "torse.pl": 4, "tete.pl": -24, **jambe("g", 60, 84, 4, 30), **jambe("d", -14, 16, 4, 44), "pose_g.k": 0.75, "pose_d.k": 0.75}, 0.12: PENDU}, avec(GARDE, jambes__k=1), hold=True, ips=60, range=True)
clip("hisse", 0.38, {
    0.0: PENDU,
    ph(1.30): {"bassin.x": 0.0, "bassin.pl": 0, "torse.pl": 5, "tete.pl": -18, **jambe("g", 70, 92, 6, 24), **jambe("d", 2, 24, 4, 40), **pose("g", _a, 0.205, 1.30, 1, 4, 50, 0.2), **pose("d", _a, -0.205, 1.30, 1, 4, 50, 0.2)},
    ph(1.00): {"bassin.x": -0.03, "bassin.pl": 8, "dos.pl": 6, "torse.pl": 14, "tete.pl": -20, "epaule_g.ec": 14, "epaule_d.ec": 14, **jambe("g", 94, 104, 10, 20), **jambe("d", -4, 20, 4, 44), **pose("g", _a, 0.215, 1.00, 1, 22, 16, 0.7), **pose("d", _a, -0.215, 1.00, 1, 22, 16, 0.7)},
    ph(0.70): {"bassin.x": -0.05, "bassin.z": 0.0, "bassin.pl": 32, "dos.pl": 14, "torse.pl": 24, "tete.pl": -36, "epaule_g.ec": 4, "epaule_d.ec": 4, **jambe("g", 128, 112, 16, 14), **jambe("d", 10, 26, 4, 46), **pose("g", _a, 0.225, 0.70, 1, 36, 0, 0.5), **pose("d", _a, -0.225, 0.70, 1, 36, 0, 0.5)},
    ph(0.42): {"bassin.x": -0.07, "bassin.z": -0.07, "bassin.pl": 50, "dos.pl": 14, "torse.pl": 22, "torse.ro": 4, "tete.pl": -46, **jambe("g", 150, 118, 16, 4), **jambe("d", 30, 44, 4, 44), **pose("g", 0.31, 0.230, 0.42, 1, 38, 0, 0.2), **pose("d", 0.31, -0.230, 0.42, 1, 38, 0, 0.2)},
    ph(0.18): {"bassin.x": -0.10, "bassin.z": -0.30, "bassin.pl": 54, "dos.pl": 14, "torse.pl": 24, "tete.pl": -50, **jambe("g", 152, 128, 14, 0), **jambe("d", 68, 92, 6, 40), **pose("g", 0.20, 0.240, 0.18, 1, 36, 0, 0), **pose("d", 0.20, -0.240, 0.18, 1, 36, 0, 0)},
    ph(0.05): {"pose_g.k": 0.6, "pose_d.k": 0.8},
    0.38: {"bassin.x": -0.05, "bassin.z": -0.34, "bassin.pl": 34, "dos.pl": 10, "torse.pl": 16, "torse.ro": 0, "tete.pl": -34, **jambe("g", 112, 116, 8, 38), **jambe("d", 84, 118, 6, 62), **pose("g", 0.05, 0.26, 0.0, 0, 30, 0, 0), **pose("d", 0.05, -0.26, 0.0, 0, 30, 0, 0)},
}, avec(GARDE, jambes__k=1, bras_g__av=30, bras_d__av=20, bras_g__ec=30, bras_d__ec=34, avantbras_g__fl=40, avantbras_d__fl=40), hold=True, ips=60, reach=HAUT, range=True)

# Échelle : barreaux tous les 30 cm, à 24 cm devant l'axe du corps. Un cycle monte de 1,20 m ; à rebours, on descend.
MONTE, BARREAU = 1.2, 0.24


def grimpe(f):
    a = TAU * f
    p = {"jambes.k": 0, "bassin.x": -0.10, "bassin.z": -0.06 + 0.014 * cos(2 * a), "bassin.y": 0.030 * cos(a), "bassin.pl": 8, "bassin.ro": 5 * cos(a), "bassin.la": 6 * cos(a), "dos.pl": 2, "torse.pl": 4, "torse.la": -9 * cos(a), "torse.ro": -5 * cos(a), "cou.pl": -8, "tete.pl": -24, "sac.pl": 3 * cos(2 * a - 1)}
    doux = lambda t: t * t * (3 - 2 * t)
    for c, s, d in (("g", 1, 0.0), ("d", -1, 0.5)):
        # La main tient son barreau une demi-période, puis monte de deux barreaux de plus que lui.
        u = (f + d) % 1
        z, h = (1.50 - MONTE * u, 0) if u < 0.5 else (0.90 + 0.60 * doux((u - 0.5) * 2), math.sin(math.pi * (u - 0.5) * 2))
        p |= pose(c, BARREAU + 0.012 - 0.07 * h, 0.17 * s, z, 1, 0, 62, 0.35) | {f"epaule_{c}.ec": 26 * max(0, (z - 1.15) / 0.4)}
        u = (f + d + 0.5) % 1
        z, h = (0.60 - MONTE * u, 0) if u < 0.5 else (0.0 + 0.60 * doux((u - 0.5) * 2), math.sin(math.pi * (u - 0.5) * 2))
        # La semelle porte sur le barreau par la boule du pied.
        p |= {f"pied_{c}.x": BARREAU - 0.105 - 0.09 * h, f"pied_{c}.y": 0.030 * s, f"pied_{c}.z": z + 0.004, f"pied_{c}.pl": 4 - 10 * h, f"pied_{c}.la": 10, f"genou_{c}.ec": 22}
    return p


cycle("echelle", MONTE / 2.2, grimpe, ips=40, climb=MONTE, rung=0.30, range=True)

# --- Portes, grille, jeton, guet -----------------------------------------------------------------------------------------------

_o = _p(GARDE, "torse.la", "torse.pl", "tete.la", "tete.pl")
arme("ouvre_porte", 0.2, {
    0.0: {**_o, **pose("g", 0.30, 0.16, 1.00, 0, 0, 80)},
    0.06: {"torse.la": -14, "torse.pl": 8, **pose("g", 0.44, 0.12, 1.05, 1, 0, 80)},
    0.13: {"torse.la": -26, "torse.pl": 12, **pose("g", 0.50, 0.14, 1.07, 1, 0, 80)},
    0.2: {**_o, **pose("g", 0.34, 0.24, 1.00, 0, 0, 70)},
}, GARDE, "g", push=0.06)
arme("epaule_porte", 0.35, {
    0.0: {"torse.la": 0, "torse.pl": 6, "torse.ro": 0, "tete.la": 0, "tete.pl": 0, "bras_d.av": 10, "bras_d.ec": 16, "avantbras_d.fl": 60, "bras_g.av": 10, "bras_g.ec": 14, "avantbras_g.fl": 40, "epaule_d.av": 0},
    0.10: {"torse.la": -20, "torse.pl": -4, "tete.la": 14, "bras_d.av": -6, "avantbras_d.fl": 96},
    0.18: {"torse.la": 52, "torse.pl": 26, "torse.ro": 8, "tete.la": -34, "tete.pl": -8, "epaule_d.av": 18, "bras_d.av": 26, "bras_d.ec": 6, "avantbras_d.fl": 118, "bras_g.av": 40, "avantbras_g.fl": 86},
    0.23: {"torse.la": 46, "torse.pl": 18, "epaule_d.av": 10},
    0.35: {"torse.la": 0, "torse.pl": 6, "torse.ro": 0, "tete.la": 0, "tete.pl": 0, "bras_d.av": 10, "bras_d.ec": 16, "avantbras_d.fl": 60, "bras_g.av": 10, "bras_g.ec": 14, "avantbras_g.fl": 40, "epaule_d.av": 0},
}, GARDE, hit=0.18)

# Grille d'un mètre : on la saisit par les bords, on la décroche d'un à-coup, on la couche à gauche.
_g2 = {k: ACCROUPI.get(k, 0.0) for k in ("bassin.x", "bassin.z", "bassin.y", "bassin.la", "bassin.pl", "torse.la", "torse.pl", "tete.pl", "tete.la")}
clip("degage_grille", 0.65, {
    0.0: {**_g2, **pose("g", 0.36, 0.26, 0.60, 0, 0, 84), **pose("d", 0.36, -0.26, 0.60, 0, 0, 84)},
    0.10: {"bassin.x": -0.02, "torse.pl": 8, **pose("g", 0.43, 0.40, 0.58, 1, 14, 84), **pose("d", 0.43, -0.40, 0.58, 1, 14, 84)},
    0.20: {"bassin.x": -0.02, "torse.pl": 14, "tete.pl": -20, **pose("g", 0.43, 0.40, 0.58, 1, 14, 84), **pose("d", 0.43, -0.40, 0.58, 1, 14, 84)},
    0.28: {"bassin.x": -0.17, "bassin.z": -0.30, "torse.pl": -4, "tete.pl": -26, **pose("g", 0.24, 0.40, 0.66, 1, 14, 84), **pose("d", 0.24, -0.40, 0.66, 1, 14, 84)},
    0.46: {"bassin.la": 26, "torse.la": 42, "torse.pl": 12, "tete.la": -34, "bassin.y": 0.05, **pose("g", -0.02, 0.44, 0.52, 1, 14, 84), **pose("d", 0.28, 0.16, 0.52, 1, 14, 84)},
    0.54: {"bassin.la": 24, "torse.la": 38, "pose_g.k": 0.9, "pose_d.k": 0.9, "pose_g.z": 0.42, "pose_d.z": 0.42},
    0.65: {**_g2, **pose("g", 0.20, 0.34, 0.50, 0, 0, 70), **pose("d", 0.30, -0.24, 0.50, 0, 0, 70)},
}, ACCROUPI, loose=0.28, down=0.52, range=True)

arme("lance_jeton", 0.25, {
    0.0: {**_o, "bras_g.av": 4, "bras_g.ec": 13, "avantbras_g.fl": 24, "main_g.pl": 8},
    0.08: {"torse.la": 16, "torse.pl": 8, "bras_g.av": -26, "bras_g.ec": 18, "avantbras_g.fl": 62, "main_g.pl": 34},
    0.15: {"torse.la": -14, "torse.pl": 2, "bras_g.av": 62, "bras_g.ec": 10, "avantbras_g.fl": 30, "main_g.pl": -26},
    0.25: {**_o, "bras_g.av": 4, "bras_g.ec": 13, "avantbras_g.fl": 24, "main_g.pl": 8},
}, GARDE, "g", release=0.14)

# Un garde robot regarde avant de se tourner : la tête part, le buste suit, la tête revient la première. À ajouter par-dessus tout le reste.
clip("tete_balaie", 1.2, {
    0.0: {"tete.la": 0, "cou.la": 0, "torse.la": 0, "tete.pl": 0},
    0.20: {"tete.la": 38, "cou.la": 14, "torse.la": 2, "tete.pl": -3},
    0.36: {"tete.la": 40, "cou.la": 16, "torse.la": 13},
    0.50: {"tete.la": 38, "cou.la": 14, "torse.la": 14, "tete.pl": 0},
    0.74: {"tete.la": -38, "cou.la": -14, "torse.la": 2, "tete.pl": -3},
    0.88: {"tete.la": -40, "cou.la": -16, "torse.la": -13},
    1.00: {"tete.la": -36, "cou.la": -12, "torse.la": -13, "tete.pl": 0},
    1.2: {"tete.la": 0, "cou.la": 0, "torse.la": 0, "tete.pl": 0},
}, {}, ips=20, ajout=True)
del miroir


# --- Gestes adaptés d'une bibliothèque libre (scripts/art/mouvements.ts, docs/CREDITS.md) --------------------------
# Ils remplacent ceux du même nom écrits plus haut, et ajoutent les allures de côté et en reculant.


def adaptes():
    import base64
    import json
    import pathlib
    import struct

    from mathutils import Quaternion, Vector

    from tripot.anim import CLIPS
    from tripot.squelette import CORPS

    tout = json.loads((pathlib.Path(__file__).parents[2] / "mouvement" / "theheist.json").read_text())
    corps = tout["vrai" if VRAI else "jouet"]
    ici = json.loads(json.dumps(CORPS))
    if corps["corps"] != ici:
        raise ValueError("mouvement/theheist.json n'est pas fait pour ce squelette : relancer scripts/art/mouvements.ts")
    os_ = tout["os"]
    for nom, c in corps["clips"].items():
        octets = base64.b64decode(c["rot"])
        v = struct.unpack(f"<{len(octets) // 2}h", octets)
        n = len(c["bassin"])
        rot = []
        for i in range(n):
            a = i * len(os_) * 4
            rot.append({o: Quaternion((v[a + k * 4 + 3], *v[a + k * 4 : a + k * 4 + 3])).normalized() for k, o in enumerate(os_)})
        CLIPS[nom] = {"rot": rot, "bassin": [Vector(b) for b in c["bassin"]], "ips": c["ips"], "extras": {**{k: x for k, x in CLIPS.get(nom, {}).get("extras", {}).items() if k not in ("hold", "speed", "steps", "height")}, **c["extras"]}}


adaptes()


def fichier(g):
    from tripot.anim import CLIPS
    from tripot.squelette import CHEVILLE, ORTEILS, PAUME

    if VRAI:
        for c in "gd":
            g.point(f"paume_{c}", f"main_{c}", PAUME[c], (0, 0, -1))
            g.point(f"boule_{c}", f"pied_{c}", (ORTEILS[0], 0, -CHEVILLE), (0, 0, -1))
    for nom, c in CLIPS.items():
        g.animation(nom, c)
