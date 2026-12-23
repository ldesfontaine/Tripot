"""
Écriture des animations. Un clip est soit une fonction de la phase (marche, course), soit des clés éparses :
{temps: {réglage: valeur}}. Chaque réglage a sa propre courbe ; décaler ses clés donne le chevauchement des
mouvements (la tête suit le torse, la main finit après le bras).
"""

import math

from .squelette import CHEVILLE, ORTEILS, VRAI, au_sol, rotations

TAU = math.tau
CLIPS = {}
# Gestes joués à terre, à vérifier contre le sol quand le corps change de proportions.
A_TERRE = ("rampe", "releve_", "tombe_", "slide", "stun")


def courbe(cles, duree, boucle):
    """Hermite cubique, tangente nulle aux extrêmes : ralentit aux poses, ne dépasse jamais."""
    c = sorted(cles)
    if len(c) == 1:
        return lambda t: c[0][1]
    if boucle:
        c = [(c[-1][0] - duree, c[-1][1])] + c + [(c[0][0] + duree, c[0][1])]
        if len(c) > 3 and c[1][0] - c[0][0] < 1e-6:
            c = c[1:]
    n = len(c)
    m = [0.0] * n
    for i in range(n):
        a, b = (i - 1, i + 1)
        if boucle:
            if a < 0 or b >= n:
                k = c[1:-1] or c
                continue
        elif a < 0 or b >= n:
            continue
        d0, d1 = (c[i][1] - c[a][1]) / (c[i][0] - c[a][0]), (c[b][1] - c[i][1]) / (c[b][0] - c[i][0])
        m[i] = 0.0 if d0 * d1 <= 0 else 2 * d0 * d1 / (d0 + d1)

    def f(t):
        if t <= c[0][0]:
            return c[0][1]
        if t >= c[-1][0]:
            return c[-1][1]
        i = 0
        while t > c[i + 1][0]:
            i += 1
        h = c[i + 1][0] - c[i][0]
        u = (t - c[i][0]) / h
        return (2 * u**3 - 3 * u * u + 1) * c[i][1] + (u**3 - 2 * u * u + u) * h * m[i] + (3 * u * u - 2 * u**3) * c[i + 1][1] + (u**3 - u * u) * h * m[i + 1]

    return f


def clip(nom, duree, cles, base=None, boucle=False, ips=30, plus=None, **extras):
    """`base` : pose de fond ; `plus(t, pose)` : retouche calculée (respiration, tremblement)."""
    base = dict(base or {})
    pistes = {}
    for t, p in cles.items():
        for k, v in p.items():
            pistes.setdefault(k, []).append((t, v))
    fs = {k: courbe(v, duree, boucle) for k, v in pistes.items()}

    def pose(t):
        p = dict(base)
        for k, f in fs.items():
            p[k] = f(t)
        if plus:
            plus(t, p)
        return p

    echantillonne(nom, duree, pose, boucle, ips, extras)


def cycle(nom, duree, pose, ips=30, **extras):
    echantillonne(nom, duree, lambda t: pose(t / duree % 1), True, ips, extras)


def echantillonne(nom, duree, pose, boucle, ips, extras):
    n = max(1, round(duree * ips))
    vrai = n / duree
    rot, bassin = [], []
    for i in range(n + 1):
        p = pose(duree * (i % n if boucle else i) / n)
        r, b = rotations(au_sol(p, nom != "rampe", nom.startswith(("tombe_", "releve_"))) if VRAI and nom.startswith(A_TERRE) else p)
        rot.append(r), bassin.append(b)
    CLIPS[nom] = {"rot": rot, "bassin": bassin, "ips": vrai, "extras": {"loop": boucle, "duration": round(duree, 4), **extras}}


def miroir(p):
    """Échange gauche et droite."""
    out = {}
    for k, v in p.items():
        os, _, r = k.rpartition(".")
        if os.endswith("_g"):
            os = os[:-1] + "d"
        elif os.endswith("_d"):
            os = os[:-1] + "g"
        elif r in ("ro", "la", "y"):
            v = -v
        out[f"{os}.{r}"] = v if not (r == "y" and os[-2:] in ("_g", "_d")) else -v
    return out


def pas(phi, vitesse, duree, appui, avant, leve, talon=45.0, pointe=-18.0, repli=60.0):
    """
    Trajectoire d'un pied, corps immobile : pendant l'appui il recule exactement à la vitesse de marche (il ne
    glisse pas au sol), puis il revient devant. Rend x, z, pointe (degrés), orteils.
    """
    phi %= 1
    long = vitesse * duree
    fin = avant - long * appui
    if phi < appui:
        u = phi / appui
        x = avant - long * phi
        # Attaque talon, pied à plat, puis le talon se lève en pivotant sur les orteils.
        pl = pointe * max(0, 1 - u / 0.22) ** 1.5
        k = max(0, (u - 0.55) / 0.45)
        k = k * k * (3 - 2 * k)
        pl += talon * k
        a = math.radians(pl)
        if pl > 0:
            r = math.hypot(ORTEILS[0], CHEVILLE - ORTEILS[1])
            b = math.atan2(CHEVILLE - ORTEILS[1], ORTEILS[0])
            x += ORTEILS[0] - r * math.cos(a + b)  # pivot sur la boule du pied
            z = r * math.sin(a + b) - (CHEVILLE - ORTEILS[1])
        else:
            z = 0.05 * math.sin(-a)
        return x, z, pl, -max(0.0, pl) * 0.85
    u = (phi - appui) / (1 - appui)
    x1, z1, p1, _ = pas(appui - 1e-6, vitesse, duree, appui, avant, leve, talon, pointe, repli)
    x0, z0, p0, _ = pas(0, vitesse, duree, appui, avant, leve, talon, pointe, repli)
    m = -long * (1 - appui)
    h = (2 * u**3 - 3 * u * u + 1, u**3 - 2 * u * u + u, 3 * u * u - 2 * u**3, u**3 - u * u)
    x = h[0] * x1 + h[1] * m * 0.6 + h[2] * x0 + h[3] * m * 0.9
    z = z1 * (1 - u) ** 2 + z0 * u * u + leve * math.sin(math.pi * u**0.8) ** 1.15
    if u < 0.35:
        t = u / 0.35
        pl = p1 + (repli - p1) * t * t * (3 - 2 * t)
    else:
        t = (u - 0.35) / 0.65
        pl = repli + (p0 - repli) * t * t * (3 - 2 * t)
    return x, z, pl, -max(0.0, p1 * 0.85 * (1 - u * 3))
