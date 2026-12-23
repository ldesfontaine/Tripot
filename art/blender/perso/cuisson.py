"""Du détail au jeu : les pièces légères se rangent dans une seule image, reçoivent la cuisson, puis donnent trois tailles de modèle."""

import json

import bpy
import numpy as np

import atours as A
import couture as K
import usine as U
from tripot.squelette import NOMS

COTE = 2048  # finesse du rangement
CUISSON = 1024  # taille des images cuites : celle du jeu, chaque point y est déjà la moyenne de plusieurs tirs
TAILLES = {"haut": 1024, "moyen": 512, "bas": 512}


def legers(pieces, cote=COTE, serre=True):
    """Les pièces légères, UV rangées dans l'image."""
    L = [p for p in pieces if p["bas"] is not None]
    if "place" not in L[0]:
        # Une fois pour toutes : les passes d'une même séance doivent tomber au même endroit.
        L[0]["place"] = (A.imbrique if serre else A.range_ilots)([p["bas"] for p in L], 6 * cote / 2048, cote)
    return L, L[0]["place"]


def empreinte(L):
    """Une signature du rangement : des passes cuites sur deux rangements différents ne se mélangent pas."""
    import zlib

    return zlib.crc32(b"".join(np.round(p["bas"]["uv"] * 4096).astype(np.int16).tobytes() + np.round(p["bas"]["pos"] * 1000).astype(np.int16).tobytes() for p in L))


def groupes(L):
    """Des pièces éloignées les unes des autres se cuisent ensemble : moins de passages."""
    out = []
    for p in sorted(L, key=lambda p: -p["ecart"]):
        a, b = p["bas"]["pos"].min(0) - 0.02, p["bas"]["pos"].max(0) + 0.02
        for g in out:
            if g[0][0]["ecart"] <= p["ecart"] * 1.7 and all((a > d).any() or (b < c).any() for _, c, d in g):
                g.append((p, a, b))
                break
        else:
            out.append([(p, a, b)])
    return [[x[0] for x in g] for g in out]


def cuire(classe, pieces, passe, opt, sortie, dit, cote=COTE, serre=True):
    L, d = legers(pieces, cote, serre)
    dit("densité", round(d / 2), "points par mètre à 1024")
    marque = empreinte(L)
    if "lot" in opt:
        i, n = map(int, opt["lot"].split("/"))
        L = L[i::n]
    essais = int(opt.get("essais", {"couleur": 10, "rm": 8, "relief": 8, "ombre": 40}[passe]))
    paires = [(U.objet(f"bas_{k}", U.reunit(*[p["bas"] for p in g])), [h for p in g for h in p["hauts"]], max(p["ecart"] for p in g)) for k, g in enumerate(groupes(L))]
    dit(len(L), "pièces en", len(paires), "groupes")
    a, vu = U.cuire(passe, paires, CUISSON, essais)
    dit(passe, f"{vu.mean() * 100:.0f} % de l'image occupée")
    suf = f"-{opt['lot'].replace('/', 's')}" if "lot" in opt else ""
    np.savez(sortie / f"{classe}-{passe}{suf}.npz", a=a[..., :3].astype(np.float16), vu=vu, marque=marque)


def masque(classe, pieces, sortie, dit, serre=True):
    """La découpe des sourcils et des cils, vue depuis la peau."""
    L, _ = legers(pieces, serre=serre)
    tete = next(p for p in L if p["nom"] == "tete")
    out = {}
    for m in pieces:
        if m["bas"] is None:
            a, vu = U.cuire("couleur", [(U.objet(f"masque_{m['nom']}", tete["bas"]), m["hauts"], 0.006)], CUISSON, 8, vide=False)
            out[m["nom"]] = (a[..., 0] * vu).astype(np.float16)
            dit("masque", m["nom"], f"{(out[m['nom']] > 0.3).mean() * 1e4:.1f} pour dix mille")
    np.savez(sortie / f"{classe}-masques.npz", **out)


def sans_dessous(L, couvre):
    """Retire d'une pièce ce qu'une autre recouvre en entier : `couvre` = {dessous: [dessus]}. Un rang de triangles reste au bord,
    pour qu'aucun jour ne s'ouvre quand le corps plie. Le rangement de l'image ne change pas."""
    par = {p["nom"]: p["bas"] for p in L}
    ote = {}
    for nom, dessus in couvre.items():
        if nom not in par:
            continue
        b = par[nom]
        S = [A.Surface(par[d]["pos"], par[d]["tri"], None) for d in dessus if d in par]
        # Les sommets dédoublés par les coutures d'UV ne font qu'un.
        _, un, inv = np.unique(np.round(b["pos"] * 1e5).astype(int), axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1)
        nor = np.zeros((len(un), 3))
        np.add.at(nor, inv, b["nor"])
        nor = A.unit(nor)
        sous = np.array([any(s.rayon(p - n * 0.004, n, 0.045) for s in S) for p, n in zip(b["pos"][un], nor)])
        t = inv[b["tri"]]
        nu = np.zeros(len(un), bool)
        nu[t[~sous[t].all(1)]] = True
        garde = ~(~nu[t]).all(1)
        ote[nom] = int((~garde).sum())
        b["tri"] = b["tri"][garde]
    return ote


def reduit_modele(p, but):
    """Un modèle plus léger, UV et poids conservés : Blender retire des arêtes, les bords d'îlots restent."""
    if but >= len(p["tri"]):
        return p
    # On ressoude les sommets que les coutures d'UV avaient séparés.
    _, un, inv = np.unique(np.round(p["pos"] * 1e5).astype(int), axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    tri = inv[p["tri"]]
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri, coin = tri[ok], p["tri"][ok]
    o = U.maillage("r", p["pos"][un], tri, p["uv"][coin.ravel()])
    G = [o.vertex_groups.new(name=n) for n in NOMS]
    for j, g in enumerate(G):
        for i in np.nonzero(p["w"][un, j] > 0.004)[0]:
            g.add([int(i)], float(p["w"][un[i], j]), "REPLACE")
    m = o.modifiers.new("d", "DECIMATE")
    m.ratio = but / len(tri)
    m.use_collapse_triangulate = True
    m.delimit = {"UV"}
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = e.data
    v = K.points(me)
    me.calc_loop_triangles()
    t = np.array([x.vertices[:] for x in me.loop_triangles]).reshape(-1, 3)
    l = np.array([x.loops[:] for x in me.loop_triangles]).reshape(-1)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers["uv"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)[l]
    w = np.zeros((len(v), len(NOMS)))
    for i, x in enumerate(me.vertices):
        for g in x.groups:
            w[i, g.group] = g.weight
    n = K.normales(v, t)
    bpy.data.objects.remove(o)
    k = np.concatenate([t.ravel()[:, None], np.round(uv * 1e5).astype(int)], 1)
    _, un, inv = np.unique(k, axis=0, return_index=True, return_inverse=True)
    s = t.ravel()[un]
    # Les normales d'origine valent mieux que celles d'un maillage éclairci, quand le sommet en est resté proche.
    return {"pos": v[s], "nor": n[s], "uv": uv[un], "tri": inv.reshape(-1, 3), "w": w[s] / np.maximum(w[s].sum(1, keepdims=True), 1e-9), "teinte": np.full(len(s), p["teinte"].max()), "lueur": np.full(len(s), p["lueur"].max() if "lueur" in p else 0.0)}


def silhouette(lots, but):
    """Le maillage des ombres : tout le corps et son arme en une pièce, sans image ni couture. `lots` : [(pièces, plancher de taille en m)]."""
    V, T, W, k = [], [], [], 0
    for L, petit in lots:
        for p in L:
            b = p["bas"]
            if np.ptp(b["pos"][np.unique(b["tri"])], axis=0).max() < petit:
                continue
            _, un, inv = np.unique(np.round(b["pos"] * 400).astype(int), axis=0, return_index=True, return_inverse=True)
            t = inv.reshape(-1)[b["tri"]]
            t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
            V.append(b["pos"][un]), T.append(t + k), W.append(b["w"][un])
            k += len(un)
    v, t, w = np.concatenate(V), np.concatenate(T), np.concatenate(W)
    p = {"pos": v, "uv": np.zeros((len(v), 2)), "tri": t, "w": w, "nor": np.tile((0, 0, 1.0), (len(v), 1)), "teinte": np.zeros(len(v)), "lueur": np.zeros(len(v))}
    return reduit_modele(p, but)


def modele(L, parts, but, bandes=False):
    """Réunit les pièces ; `parts` : {pièce: triangles voulus}, 0 pour l'omettre ; le reste se partage ce qui manque."""
    dur = {p["nom"]: parts[p["nom"]] for p in L if p["nom"] in parts}
    libre = [p for p in L if p["nom"] not in dur]
    k = min(1.0, (but - sum(min(n, len(next(p for p in L if p["nom"] == q)["bas"]["tri"])) for q, n in dur.items())) / max(1, sum(len(p["bas"]["tri"]) for p in libre)))
    for p in L:
        p["bas"].setdefault("lueur", np.zeros(len(p["bas"]["pos"])))
    k = 1.0 if k > 0.93 else k
    if bandes:
        # Une sangle ne garde que son dessus.
        L = [p | {"bas": p["bas"] | {"tri": p["bas"]["tri"][p["bas"]["milieu"]]}} if "milieu" in p["bas"] else p for p in L]
    out = [reduit_modele(p["bas"], dur.get(p["nom"], int(len(p["bas"]["tri"]) * k))) for p in L if dur.get(p["nom"], 1) > 0]
    d = np.cumsum([0] + [len(p["pos"]) for p in out])
    return {c: np.concatenate([p[c] for p in out]) for c in ("pos", "nor", "uv", "w", "teinte", "lueur")} | {"tri": np.concatenate([p["tri"] + x for p, x in zip(out, d)])}


def _gonfle(m, n):
    for _ in range(n):
        m = m | np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)
    return m


def rassemble(classe, source, passe, L):
    """Réunit les lots d'une passe et bouche ce que la cuisson n'a pas atteint, chaque pièce avec ses propres points : sous une
    sangle, entre les cuisses. Sans cela, un pli qui s'ouvre montrerait du noir, ou la couleur de la pièce voisine dans l'image."""
    from usine import deborde

    a = vu = None
    for f in sorted(source.glob(f"{classe}-{passe}*.npz")):
        q = np.load(f)
        if a is None:
            a, vu = q["a"].astype(np.float32), q["vu"].copy()
            continue
        neuf = q["vu"] & ~vu
        a[neuf] = q["a"][neuf]
        vu |= neuf
    cote = len(a)
    vide = {"couleur": (0.05, 0.05, 0.05), "rm": (1, 0.8, 0), "relief": (0.5, 0.5, 1), "ombre": (1, 1, 1)}[passe]
    for p in L:
        if p.get("_couvre") is None or len(p["_couvre"]) != cote:
            p["_couvre"] = A.couvre(p["bas"]["uv"], p["bas"]["tri"], cote, 1)
        m = p["_couvre"]
        i, j = np.nonzero(m)
        i0, i1, j0, j1 = i.min(), i.max() + 1, j.min(), j.max() + 1
        z, c = m[i0:i1, j0:j1], a[i0:i1, j0:j1]
        v = vu[i0:i1, j0:j1] & z
        manque = z & ~v
        if not manque.any():
            continue
        if v.sum() < 20:
            c[manque] = p.get("defaut") if passe == "couleur" and p.get("defaut") else vide
        elif passe == "relief":
            c[manque] = vide
        else:
            plein, fait = np.where(v[..., None], c, 0), v
            while (z & ~fait).any():
                avant = fait.sum()
                plein, fait = deborde(plein, fait, 12), _gonfle(fait, 12)
                if fait.sum() == avant:
                    break
            c[manque] = plein[manque]
        vu[i0:i1, j0:j1] |= z
    return deborde(a, vu, 16)


def lieux(p, cote):
    """Pour chaque point de l'image d'une pièce, sa place sur le corps au repos, et la part des bras."""
    b, a = p["bas"], np.zeros((cote, cote, 4), np.float32)
    bras = [i for i, n in enumerate(NOMS) if n.startswith(("bras_", "avantbras_", "main_"))]
    val = np.c_[b["pos"], b["w"][:, bras].sum(1)] if "w" in b else np.c_[b["pos"], np.zeros(len(b["pos"]))]
    for x, q in zip(b["uv"][b["tri"]] * cote, val[b["tri"]]):
        e = int(np.linalg.norm(np.roll(x, -1, 0) - x, axis=1).max() * 1.5) + 2
        u, v = np.meshgrid(np.linspace(0, 1, e), np.linspace(0, 1, e))
        k = u + v <= 1 + 1e-6
        u, v = u[k][:, None], v[k][:, None]
        i = np.clip((x[0] + u * (x[1] - x[0]) + v * (x[2] - x[0])).astype(int), 0, cote - 1)
        a[i[:, 1], i[:, 0]] = q[0] + u * (q[1] - q[0]) + v * (q[2] - q[0])
    vu = p["_couvre"] & (a[..., 2] > 0)
    # Un peu de débord : le bord d'un îlot ne garde pas un filet de l'ancienne teinte.
    from usine import deborde

    return deborde(a, vu, 6), _gonfle(vu, 6)


# Gris argent d'une bande réfléchissante usée, et le liseré sombre qui la borde.
ARGENT, LISERE = (0.50, 0.52, 0.53), (0.030, 0.034, 0.040)


def bandes_claires(P, L, bandes):
    """Les bandes réfléchissantes d'un uniforme, peintes dans l'image : aucun triangle de plus. Elles rendent la lumière reçue, sans
    lueur propre. `bandes` : (début du nom de la pièce, milieu z, demi-hauteur, où : f(x, y, z, bras))."""
    for nom, z0, demi, ou in bandes:
        for p in L:
            if not p["nom"].startswith(nom):
                continue
            q, vu = lieux(p, len(P["couleur"]))
            for autre in L:
                if autre is not p:
                    vu &= ~autre["_couvre"]
            ecart = np.abs(q[..., 2] - z0) - demi
            m = vu & ou(*np.moveaxis(q, -1, 0))
            dedans, bord = m & (ecart < 0), m & (ecart >= 0) & (ecart < 0.0045)
            if not dedans.any():
                raise SystemExit(f"Bande claire hors de la pièce {p['nom']}")
            # Les plis et la saleté d'origine restent, adoucis.
            gris = P["couleur"] @ np.array([0.3, 0.55, 0.15], np.float32)
            usure = np.clip(gris / max(1e-3, float(np.median(gris[dedans]))), 0.55, 1.25) ** 0.35
            fil = np.abs(ecart + 0.0065) < 0.0018
            P["couleur"][dedans] = (np.array(ARGENT, np.float32) * (usure * np.where(fil, 0.55, 1.0))[..., None])[dedans]
            P["couleur"][bord] = LISERE
            P["rm"][dedans, 1], P["rm"][dedans, 2] = 0.42, 0.0


def images(classe, source, dest, dit, L, peinture=None, tailles=TAILLES, peau=None, clarte=1.0, bandes=()):
    """Trois images par taille : couleur, relief, et (occlusion, rugosité, métal)."""
    marques = {f.name: int(np.load(f)["marque"]) for p in ("couleur", "rm", "relief", "ombre") for f in source.glob(f"{classe}-{p}*.npz")}
    if set(marques.values()) != {empreinte(L)}:
        raise SystemExit(f"Cuissons à refaire, le rangement a changé : {marques}, attendu {empreinte(L)}")
    from emballage import reduit, srgb, webp

    P = {p: rassemble(classe, source, p, L) for p in ("couleur", "rm", "relief", "ombre")}
    if clarte != 1.0:
        # Les tenues s'éclaircissent sans que les blancs débordent ; la peau garde son teint.
        chair = np.zeros(P["couleur"].shape[:2], bool)
        for p in L:
            if p["nom"] == "tete" or p["nom"].startswith(("main_", "oeil_")):
                chair |= p["_couvre"]
        c = P["couleur"]
        P["couleur"] = np.where(chair[..., None], c, 1 - (1 - np.clip(c, 0, 1)) ** clarte)
    if peau:
        # Le teint se règle après coup, sur le visage et les mains seulement.
        for p in L:
            if p["nom"] == "tete" or p["nom"].startswith("main_"):
                P["couleur"][p["_couvre"]] *= np.array(peau, np.float32)
    if peinture:
        P["couleur"] = peinture(P["couleur"], np.load(source / f"{classe}-masques.npz"))
    bandes_claires(P, L, bandes)
    # Des cheveux cuits point par point ressembleraient à une corde : leur relief s'adoucit.
    cote = P["relief"].shape[0]
    # Là où deux épaisseurs se touchent, la cuisson a pu lire l'envers de l'autre : une pente impossible, qu'on remet à plat.
    faux = _gonfle(P["relief"][..., 2] < 0.68, 1)
    P["relief"][faux] = (0.5, 0.5, 1.0)
    for p in L:
        if p.get("relief", 1.0) < 1.0:
            m = A.couvre(p["bas"]["uv"], p["bas"]["tri"], cote, 4)
            P["relief"][m] = (P["relief"][m] - (0.5, 0.5, 1.0)) * p["relief"] + (0.5, 0.5, 1.0)
    bilan = {}
    for q, t in tailles.items():
        n = reduit(P["relief"] * 2 - 1, t)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        o, rm = reduit(P["ombre"], t), reduit(P["rm"], t)
        base = dest / f"{classe}-{q}"
        c = reduit(P["couleur"], t)
        if q == "bas":
            # La petite qualité n'a pas d'image d'occlusion : l'ombre des plis passe dans la couleur.
            c = c * (0.45 + 0.55 * o[..., :1])
        x = {"couleur": webp(base.with_name(f"{base.name}-couleur.webp"), srgb(c), 88)}
        if q != "bas":
            x["relief"] = webp(base.with_name(f"{base.name}-relief.webp"), n * 0.5 + 0.5, 90)
            x["orm"] = webp(base.with_name(f"{base.name}-orm.webp"), np.stack([o[..., 0], rm[..., 1], rm[..., 2]], -1), 86)
        else:
            x["relief"] = webp(base.with_name(f"{base.name}-relief.webp"), n * 0.5 + 0.5, 86)
        bilan[q] = x | {"memoire": round(len(x) * t * t * 4 * 4 / 3)}
        dit(q, bilan[q])
    (source / f"{classe}.json").write_text(json.dumps(bilan, indent=1))
    return bilan
