"""
Le squelette commun à tous les personnages, et la façon d'écrire une pose.

Pose zéro : debout, bras le long du corps, tous les os alignés sur le repère de l'atelier (x avant, y gauche,
z haut). Une pose est un dictionnaire de réglages en degrés, lus par `rotation` :
  dos, torse, cou, tete, bassin   .pl penche en avant   .ro penche à droite   .la tourne à gauche
  bras_g, bras_d, epaule_*        .av lève en avant     .ec écarte du corps   .to tourne vers l'intérieur
  avantbras_*, tibia_*            .fl plie
  main_*                          .pl vers la paume     .ro   .la
Les jambes se posent par les chevilles : pied_g.x/.y/.z (m, au sol dans le repère du personnage), .pl pointe vers
le bas, .la ouvre vers l'extérieur ; genou_g.ec écarte le genou. bassin.x/.y/.z décale le bassin.
"""

import math
import os

from mathutils import Matrix, Quaternion, Vector

R = math.radians
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# ATELIER_CORPS=vrai : les mêmes os, aux proportions d'un vrai corps (tête 1/7,5). Tout le reste se recale dessus.
VRAI = os.environ.get("ATELIER_CORPS") == "vrai"
JOUET = {
    "hanche": 0.80, "cuisse": 0.37, "tibia": 0.35, "cheville": 0.085, "bras": 0.255, "avantbras": 0.235, "orteils": (0.115, 0.035), "aine": 0.092,
    "tronc": ((0, 0, 0.84), (0, 0, 0.93), (0, 0, 1.07), (-0.005, 0, 1.30), (0.0, 0, 1.365), (-0.13, 0, 1.24)), "epaule": (0, 0.05, 1.235), "bras_": (-0.005, 0.175, 1.235),
}
HUMAIN = {
    "hanche": 0.892, "cuisse": 0.398, "tibia": 0.402, "cheville": 0.098, "bras": 0.250, "avantbras": 0.228, "orteils": (0.120, 0.037), "aine": 0.092,
    "tronc": ((0, 0, 0.935), (-0.012, 0, 1.040), (-0.018, 0, 1.190), (-0.022, 0, 1.460), (0.002, 0, 1.535), (-0.15, 0, 1.36)), "epaule": (0, 0.035, 1.385), "bras_": (-0.004, 0.162, 1.375),
}


def charpente(c):
    """nom, parent, articulation dans la pose zéro"""
    os_ = [("racine", None, (0, 0, 0))] + [(n, p, at) for (n, p), at in zip((("bassin", "racine"), ("dos", "bassin"), ("torse", "dos"), ("cou", "torse"), ("tete", "cou"), ("sac", "torse")), c["tronc"])]
    (ex, ey, ez), (bx, by, bz), h, y, (ox, oz) = c["epaule"], c["bras_"], c["hanche"], c["aine"], c["orteils"]
    for k, s in (("g", 1), ("d", -1)):
        os_ += [
            (f"epaule_{k}", "torse", (ex, ey * s, ez)),
            (f"bras_{k}", f"epaule_{k}", (bx, by * s, bz)),
            (f"avantbras_{k}", f"bras_{k}", (bx, by * s, bz - c["bras"])),
            (f"main_{k}", f"avantbras_{k}", (bx, by * s, bz - c["bras"] - c["avantbras"])),
            (f"cuisse_{k}", "bassin", (0, y * s, h)),
            (f"tibia_{k}", f"cuisse_{k}", (0, y * s, h - c["cuisse"])),
            (f"pied_{k}", f"tibia_{k}", (0, y * s, h - c["cuisse"] - c["tibia"])),
            (f"orteils_{k}", f"pied_{k}", (ox, y * s, oz)),
        ]
    return os_


CORPS = HUMAIN if VRAI else JOUET
HANCHE, CUISSE, TIBIA, CHEVILLE, BRAS, AVANTBRAS, ORTEILS = (CORPS[k] for k in ("hanche", "cuisse", "tibia", "cheville", "bras", "avantbras", "orteils"))
OS = charpente(CORPS)
NOMS = [o[0] for o in OS]
RANG = {n: i for i, n in enumerate(NOMS)}
PARENT = {n: p for n, p, _ in OS}
ZERO = {n: Vector(p) for n, _, p in OS}
LOCAL = {n: ZERO[n] - (ZERO[PARENT[n]] if PARENT[n] else Vector()) for n in NOMS}
_JOUET = {n: Vector(at) for n, _, at in charpente(JOUET)}
LOCAL_JOUET = {n: _JOUET[n] - (_JOUET[PARENT[n]] if PARENT[n] else Vector()) for n in NOMS}

# Pose de repos (celle du fichier) : bras écartés, pour que l'ombre de contact cuite reste juste une fois animée.
REPOS = {"bras_g": Quaternion(X, R(38)), "bras_d": Quaternion(X, R(-38)), "cuisse_g": Quaternion(X, R(5)), "cuisse_d": Quaternion(X, R(-5))}
if VRAI:
    # Coudes à demi pliés : le vêtement se déforme moitié moins quand le bras s'ouvre ou se ferme.
    REPOS |= {"avantbras_g": Quaternion(Y, R(-28)), "avantbras_d": Quaternion(Y, R(-28))}


def monde(rot, bassin=Vector(), local=None):
    """Matrices monde des os, à partir des rotations locales."""
    out, local = {}, local or LOCAL
    for n in NOMS:
        m = Matrix.Translation(local[n] + (bassin if n == "bassin" else Vector())) @ rot.get(n, Quaternion()).to_matrix().to_4x4()
        out[n] = out[PARENT[n]] @ m if PARENT[n] else m
    return out


REPOS_MONDE = monde(REPOS)
_ZERO_INV = {n: Matrix.Translation(-ZERO[n]) for n in NOMS}
# Du modelage (pose zéro) vers la pose de repos.
VERS_REPOS = {n: REPOS_MONDE[n] @ _ZERO_INV[n] for n in NOMS}


def membre(chaine, largeur=0.07):
    """Poids le long d'un membre qui pend : chaine = [(os, hauteur du haut)], mélange doux aux articulations."""
    from .forme import lisse

    def poids(p):
        w = {chaine[0][0]: 1.0}
        for (a, _), (b, z) in zip(chaine, chaine[1:]):
            k = lisse(z + largeur / 2, z - largeur / 2, p.z) if largeur else float(p.z < z)
            if k > 0:
                w[b] = w[a] * k
                w[a] *= 1 - k
        return {o: v for o, v in w.items() if v > 0.004}

    return poids


def colonne(p):
    """Poids du tronc, selon la hauteur."""
    from .forme import lisse

    a, b, c = lisse(0.86, 0.98, p.z), lisse(1.0, 1.13, p.z), lisse(1.285, 1.33, p.z)
    return {k: v for k, v in {"bassin": 1 - a, "dos": a * (1 - b), "torse": b * (1 - c), "cou": c}.items() if v > 0.004}


# --- Des réglages aux rotations ----------------------------------------------------------------------------

TRONC = ("bassin", "dos", "torse", "cou", "tete", "sac")


def rotations(p):
    """Réglages (degrés, mètres) vers rotations locales et décalage du bassin."""
    if VRAI:
        # Vestes, étuis et poches : les bras tombent un peu plus loin du corps.
        p = p | {f"bras_{c}.ec": p.get(f"bras_{c}.ec", 0.0) + 7 for c in "gd"}
    g = lambda k: p.get(k, 0.0)
    rot = {}
    for n in TRONC:
        rot[n] = Quaternion(Z, R(g(n + ".la"))) @ Quaternion(Y, R(g(n + ".pl"))) @ Quaternion(X, R(g(n + ".ro")))
    for c, s in (("g", 1), ("d", -1)):
        for n in ("epaule_", "bras_"):
            n += c
            rot[n] = Quaternion(Y, -R(g(n + ".av"))) @ Quaternion(X, s * R(g(n + ".ec"))) @ Quaternion(Z, -s * R(g(n + ".to")))
        rot["avantbras_" + c] = Quaternion(Y, -R(g(f"avantbras_{c}.fl"))) @ Quaternion(Z, -s * R(g(f"avantbras_{c}.to")))
        m = "main_" + c
        rot[m] = Quaternion(X, -s * R(g(m + ".pl"))) @ Quaternion(Y, -R(g(m + ".ro"))) @ Quaternion(Z, s * R(g(m + ".la")))
    bassin = Vector((g("bassin.x"), g("bassin.y"), g("bassin.z")))
    if VRAI:
        p, bassin = recale(p, rot, bassin)
        g = lambda k: p.get(k, 0.0)
    base = Matrix.Translation(LOCAL["bassin"] + bassin) @ rot["bassin"].to_matrix().to_4x4()
    for c, s in (("g", 1), ("d", -1)):
        jambe(p, c, s, base, rot)
    if "poing.x" in p:
        tenue(p, rot, bassin)
    for c in "gd":
        if p.get(f"pose_{c}.k", 0) > 0:
            appui(p, rot, bassin, c)
    return rot, bassin


def recale(p, rot, bassin):
    """Les poses sont écrites pour le corps jouet : le bassin garde sa part de hauteur (couché reste couché), les mains
    gardent leur place par rapport aux épaules. Les pieds et les mains posées sur le décor ne bougent pas."""
    haut = bassin.copy()
    haut.z *= CORPS["tronc"][0][2] / JOUET["tronc"][0][2]
    appui = min(1.0, max(0, p.get("pose_g.k", 0)) + max(0, p.get("pose_d.k", 0)))
    if "poing.x" in p or appui:
        a, b = monde(rot, bassin, LOCAL_JOUET), monde(rot, haut)
        milieu = lambda m: (m["epaule_g"] @ Vector() + m["epaule_d"] @ Vector()) / 2
        d = milieu(b) - milieu(a)
        # Une main sur le décor : ce sont les épaules qui gardent leur hauteur, les jambes plient davantage.
        haut -= (d + Vector((0, 0, 0.012))) * appui
        d *= 1 - appui
        p = dict(p)
        for c in "gd":
            # Les jambes, plus longues, se replient plus haut pour passer au même endroit.
            if f"cuisse_{c}.av" in p:
                p[f"cuisse_{c}.av"] += 20 * appui
                p[f"tibia_{c}.fl"] = p.get(f"tibia_{c}.fl", 0) + 6 * appui
        for k in ("poing", "libre"):
            for e, v in zip("xyz", d):
                if f"{k}.{e}" in p:
                    p[f"{k}.{e}"] += v
        if p.get("libre.k", 0) > 0 and "libre.y" in p:
            # La main libre cherche à la ceinture : ce corps y est plus épais.
            r = math.hypot(p["libre.x"], p["libre.y"]) or 1
            p["libre.x"] += 0.045 * p["libre.x"] / r
            p["libre.y"] += 0.045 * p["libre.y"] / r
    return p, haut


# Ce qui touche le sol : os, point depuis l'os, rayon de chair.
APPUIS = [("tibia", (0.02, 0, 0), 0.058), ("pied", (-0.05, 0, -CHEVILLE), 0.0), ("orteils", (0.075, 0, -ORTEILS[1]), 0.0), ("avantbras", (0, 0, 0), 0.045), ("main", (0, 0, -0.09), 0.02), ("cuisse", (-0.05, 0, 0), 0.095)]


# Tronc et tête, pour un corps couché : os, point, rayon de chair.
COUCHE = [("bassin", (0, 0, 0), 0.115), ("torse", (0, 0, 0.10), 0.145), ("tete", (0.01, 0, 0.08), 0.105)]


def au_sol(p, souleve=True, couche=False):
    """Pour un geste joué à terre : plie d'abord les jambes trop longues, puis soulève le corps, jusqu'à ce que rien ne passe dessous."""
    p = dict(p)

    def bas(*os):
        r, b = rotations(p)
        m = monde(r, b)
        return min((m[f"{o}_{c}"] @ Vector(at)).z - e for o, at, e in APPUIS for c in "gd" if (o, c) in os or not os)

    for c in "gd":
        if f"cuisse_{c}.av" not in p:
            continue
        for _ in range(16):
            if bas(("tibia", c)) >= -0.004:
                break
            p[f"cuisse_{c}.av"] += 2.5
            p[f"tibia_{c}.fl"] = p.get(f"tibia_{c}.fl", 0) + 2.5
        for _ in range(12):
            if bas(("pied", c), ("orteils", c)) >= -0.006:
                break
            p[f"tibia_{c}.fl"] = p.get(f"tibia_{c}.fl", 0) + 2.5
    for _ in range(4 if souleve else 0):
        d = bas()
        if d >= -0.004:
            break
        p["bassin.z"] = p.get("bassin.z", 0) - d
    if couche:
        # Étendu, on repose sur ce qui touche en premier ; debout, on n'y touche pas.
        r, b = rotations(p)
        m = monde(r, b)
        h = (m["bassin"] @ Vector()).z
        k = max(0.0, min(1.0, (0.55 - h) / 0.20))
        k = k * k * (3 - 2 * k)
        d = min([bas()] + [(m[o] @ Vector(at)).z - e for o, at, e in COUCHE])
        # Le décalage est donné pour le corps jouet : `recale` l'agrandit ensuite.
        p["bassin.z"] = p.get("bassin.z", 0) - (d - 0.004) * k / (CORPS["tronc"][0][2] / JOUET["tronc"][0][2])
    return p


# --- Poser une main sur le décor -----------------------------------------------------------------------------
# Milieu de la paume, depuis l'os de la main ; le client s'en sert aussi (figures.ts, `PALM`).
PAUME = {c: Vector((0, -s * 0.024, -0.068) if VRAI else (0, -s * 0.028, -0.050)) for c, s in (("g", 1), ("d", -1))}


def appui(p, rot, bassin, c):
    """`pose_g.x/.y/.z` : où se pose la paume gauche (repère du personnage). `pose_g.k` : part de contact, 0 à 1.
    `pose_g.la` tourne les doigts vers l'intérieur ; `pose_g.le` : 0 à plat, 90 paume contre le mur, doigts en haut."""
    g = lambda k, d=0.0: p.get(f"pose_{c}.{k}", d)
    s = 1 if c == "g" else -1
    # Bras le long du corps : doigts vers -z, paume vers l'intérieur. À plat : doigts devant, paume dessous.
    plat = axes(Vector((0, -s, 0)), Vector((0, 0, s)), Vector((-1, 0, 0)))
    main = Quaternion(Z, -s * R(g("la"))) @ Quaternion(Y, -R(g("le"))) @ plat
    but = Vector((g("x"), g("y"), g("z")))
    avant = {o: rot.get(o, Quaternion()).copy() for o in (f"bras_{c}", f"avantbras_{c}", f"main_{c}")}
    vers(rot, bassin, c, but, main, Vector((-0.35, 0.9 * s, -0.55 + g("coude"))), creux=PAUME[c])
    for o, q in avant.items():
        rot[o] = q.slerp(rot[o] if q.dot(rot[o]) >= 0 else -rot[o], min(1.0, g("k")))


# --- Tenir une arme ----------------------------------------------------------------------------------------
# Repère d'une arme : x vers la bouche, z vers le haut, origine au milieu du poing droit. Bras le long du corps, elle
# pointe vers le sol, dans l'axe de l'avant-bras.
POING = {c: Vector((0.008, -s * 0.034, -0.080) if VRAI else (0.005, -s * 0.015, -0.055)) for c, s in (("g", 1), ("d", -1))}
ARME_EN_MAIN = Quaternion(Y, R(90))


def axes(x, y, z):
    return Matrix((x, y, z)).transposed().to_quaternion()


def tenue(p, rot, bassin):
    """Les deux bras vont chercher l'arme : `poing.x/.y/.z` place la main droite (repère du personnage), `canon.la/.mo/.ro`
    oriente l'arme, `appui.x/.y/.z` place la main gauche sur elle (repère de l'arme, paume dessous). `libre.x/.y/.z` et
    `libre.k` (0 à 1) détachent la main gauche vers un autre point du personnage."""
    g = lambda k, d=0.0: p.get(k, d)
    arme = Quaternion(Z, R(g("canon.la"))) @ Quaternion(Y, -R(g("canon.mo"))) @ Quaternion(X, R(g("canon.ro")))
    poing = Vector((g("poing.x"), g("poing.y"), g("poing.z")))
    vers(rot, bassin, "d", poing, arme @ ARME_EN_MAIN.inverted(), Vector((-0.35, -0.90 if VRAI else -0.75, -1.0 + g("coude_d.z"))))
    if "appui.x" not in p:
        return
    doigts = Vector((0.45, -0.88, 0.12)).normalized()
    paume = axes(Vector((0, 0, 1)).cross(doigts).normalized(), Vector((0, 0, 1)).cross(doigts).cross(doigts).normalized(), -doigts)
    k = g("libre.k")
    but = (poing + arme @ Vector((g("appui.x"), g("appui.y"), g("appui.z")))).lerp(Vector((g("libre.x"), g("libre.y"), g("libre.z"))), k)
    vers(rot, bassin, "g", but, arme @ paume, Vector((-0.2, 0.75, -1.0)), k)


def vers(rot, bassin, c, poing, main, coude, souple=0.0, creux=None):
    """Cinématique inverse d'un bras : le milieu du poing atteint `poing`, la main prend l'orientation `main`.
    `souple` : 1 laisse la main dans l'axe de l'avant-bras."""
    m = monde(rot, bassin)
    ep = m[f"epaule_{c}"]
    s = ep @ LOCAL[f"bras_{c}"]
    v = poing - main @ ((creux or POING[c]) * (1 - souple * 0.5)) - s
    l = max(0.08, min(v.length, (BRAS + AVANTBRAS) * 0.998))
    v.normalize()
    d = (coude - v * coude.dot(v)).normalized()
    a = math.acos(max(-1, min(1, (BRAS**2 + l * l - AVANTBRAS**2) / (2 * BRAS * l))))
    pointe = s + (v * math.cos(a) + d * math.sin(a)) * BRAS
    fin = s + v * l
    haut, bas = (s - pointe).normalized(), (pointe - fin).normalized()
    # L'avant-bras plie vers l'avant du bras : son x regarde du côté de la main.
    x = -bas - haut * -bas.dot(haut)
    x = x.normalized() if x.length > 1e-4 else -d
    y = haut.cross(x)
    qb = axes(x, y, haut)
    qa = axes(y.cross(bas).normalized(), y, bas)
    qe = ep.to_quaternion()
    rot[f"bras_{c}"] = qe.inverted() @ qb
    rot[f"avantbras_{c}"] = qb.inverted() @ qa
    rot[f"main_{c}"] = qa.inverted() @ main.slerp(qa, souple) if main.dot(qa) >= 0 else qa.inverted() @ main.slerp(-qa, souple)


def jambe(p, c, s, base, rot):
    """Cinématique inverse à deux os : la cheville atteint sa cible, le genou regarde devant."""
    g = lambda k, d=0.0: p.get(f"pied_{c}.{k}", d)
    if "jambes.k" in p:
        # Des pieds posés (0) aux jambes libres (1) : pour tomber et se relever.
        poses = []
        for libre in (False, True):
            r = {}
            jambe({k: v for k, v in p.items() if k != "jambes.k" and (libre or not k.startswith(("cuisse_", "tibia_")))}, c, s, base, r)
            poses.append(r)
        for os in poses[0]:
            a, b = poses[0][os], poses[1][os]
            rot[os] = a.slerp(b if a.dot(b) >= 0 else -b, min(1, max(0, p["jambes.k"])))
        return
    if p.get(f"cuisse_{c}.av") is not None:
        # Jambe libre : angles directs, dans le repère du bassin.
        q = lambda k: p.get(k, 0.0)
        rot["cuisse_" + c] = Quaternion(Y, -R(q(f"cuisse_{c}.av"))) @ Quaternion(X, s * R(q(f"cuisse_{c}.ec"))) @ Quaternion(Z, s * R(q(f"cuisse_{c}.la")))
        rot["tibia_" + c] = Quaternion(Y, R(q(f"tibia_{c}.fl")))
        rot["pied_" + c] = Quaternion(Y, R(g("pl")))
        rot["orteils_" + c] = Quaternion(Y, -R(g("or")))
        return
    la = s * R(g("la", 7.0))
    pied = Quaternion(Z, la) @ Quaternion(Y, R(g("pl"))) @ Quaternion(X, R(g("ro")))
    but = Vector((g("x"), 0.1 * s + g("y"), g("z") + CHEVILLE))
    h = base @ LOCAL["cuisse_" + c]
    v = but - h
    l = min(v.length, (CUISSE + TIBIA) * 0.9995)
    v.normalize()
    cible = h + v * l
    # Plan de flexion : devant, tourné comme le pied, plus ou moins ouvert.
    ouvre = la * 0.6 + s * R(p.get(f"genou_{c}.ec", 0.0))
    devant = Quaternion(Z, ouvre) @ (base.to_quaternion() @ X * 0.35 + X * 0.65)
    devant = (devant - v * devant.dot(v)).normalized()
    a = math.acos(max(-1, min(1, (CUISSE**2 + l * l - TIBIA**2) / (2 * CUISSE * l))))
    genou = h + (v * math.cos(a) + devant * math.sin(a)) * CUISSE
    cote = v.cross(devant).normalized() * -1  # y du membre : la gauche

    def oriente(haut):
        haut = haut.normalized()
        y = (cote - haut * cote.dot(haut)).normalized()
        x = y.cross(haut)
        return Matrix((x, y, haut)).transposed().to_quaternion()

    qc, qt = oriente(h - genou), oriente(genou - cible)
    qb = base.to_quaternion()
    rot["cuisse_" + c] = qb.inverted() @ qc
    rot["tibia_" + c] = qc.inverted() @ qt
    rot["pied_" + c] = qt.inverted() @ pied
    rot["orteils_" + c] = Quaternion(Y, -R(g("or")))
