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

from mathutils import Matrix, Quaternion, Vector

R = math.radians
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

HANCHE = 0.80
CUISSE, TIBIA, CHEVILLE = 0.37, 0.35, 0.085
BRAS, AVANTBRAS = 0.255, 0.235

# nom, parent, articulation dans la pose zéro
OS = [
    ("racine", None, (0, 0, 0)),
    ("bassin", "racine", (0, 0, 0.84)),
    ("dos", "bassin", (0, 0, 0.93)),
    ("torse", "dos", (0, 0, 1.07)),
    ("cou", "torse", (-0.005, 0, 1.30)),
    ("tete", "cou", (0.0, 0, 1.365)),
    ("sac", "torse", (-0.13, 0, 1.24)),
]
for c, s in (("g", 1), ("d", -1)):
    OS += [
        (f"epaule_{c}", "torse", (0, 0.05 * s, 1.235)),
        (f"bras_{c}", f"epaule_{c}", (-0.005, 0.175 * s, 1.235)),
        (f"avantbras_{c}", f"bras_{c}", (-0.005, 0.175 * s, 1.235 - BRAS)),
        (f"main_{c}", f"avantbras_{c}", (-0.005, 0.175 * s, 1.235 - BRAS - AVANTBRAS)),
        (f"cuisse_{c}", "bassin", (0, 0.092 * s, HANCHE)),
        (f"tibia_{c}", f"cuisse_{c}", (0, 0.092 * s, HANCHE - CUISSE)),
        (f"pied_{c}", f"tibia_{c}", (0, 0.092 * s, HANCHE - CUISSE - TIBIA)),
        (f"orteils_{c}", f"pied_{c}", (0.115, 0.092 * s, 0.035)),
    ]
NOMS = [o[0] for o in OS]
RANG = {n: i for i, n in enumerate(NOMS)}
PARENT = {n: p for n, p, _ in OS}
ZERO = {n: Vector(p) for n, _, p in OS}
LOCAL = {n: ZERO[n] - (ZERO[PARENT[n]] if PARENT[n] else Vector()) for n in NOMS}

# Pose de repos (celle du fichier) : bras écartés, pour que l'ombre de contact cuite reste juste une fois animée.
REPOS = {"bras_g": Quaternion(X, R(38)), "bras_d": Quaternion(X, R(-38)), "cuisse_g": Quaternion(X, R(5)), "cuisse_d": Quaternion(X, R(-5))}


def monde(rot, bassin=Vector()):
    """Matrices monde des os, à partir des rotations locales."""
    out = {}
    for n in NOMS:
        m = Matrix.Translation(LOCAL[n] + (bassin if n == "bassin" else Vector())) @ rot.get(n, Quaternion()).to_matrix().to_4x4()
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
    base = Matrix.Translation(LOCAL["bassin"] + bassin) @ rot["bassin"].to_matrix().to_4x4()
    for c, s in (("g", 1), ("d", -1)):
        jambe(p, c, s, base, rot)
    if "poing.x" in p:
        tenue(p, rot, bassin)
    for c in "gd":
        if p.get(f"pose_{c}.k", 0) > 0:
            appui(p, rot, bassin, c)
    return rot, bassin


# --- Poser une main sur le décor -----------------------------------------------------------------------------
# Milieu de la paume, depuis l'os de la main ; le client s'en sert aussi (figures.ts, `PALM`).
PAUME = {"g": Vector((0, -0.028, -0.050)), "d": Vector((0, 0.028, -0.050))}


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
POING = {"g": Vector((0.005, -0.015, -0.055)), "d": Vector((0.005, 0.015, -0.055))}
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
    vers(rot, bassin, "d", poing, arme @ ARME_EN_MAIN.inverted(), Vector((-0.35, -0.75, -1.0 + g("coude_d.z"))))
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
