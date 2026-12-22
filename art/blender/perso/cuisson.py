"""Du détail au jeu : les pièces légères se rangent dans une seule image, reçoivent la cuisson, puis donnent trois tailles de modèle."""

import json

import bpy
import numpy as np

import atours as A
import couture as K
import usine as U
from tripot.squelette import NOMS

COTE = 2048
TAILLES = {"haut": 1024, "bas": 512}


def legers(pieces, cote=COTE):
    """Les pièces légères, UV rangées dans l'image."""
    L = [p for p in pieces if p["bas"] is not None]
    d = A.range_ilots([p["bas"] for p in L], 6 * cote / 2048, cote)
    return L, d


def cuire(classe, pieces, passe, opt, sortie, dit, cote=COTE):
    L, d = legers(pieces, cote)
    dit("densité", round(d / 2), "points par mètre à 1024")
    if "lot" in opt:
        i, n = map(int, opt["lot"].split("/"))
        L = L[i::n]
    essais = int(opt.get("essais", {"couleur": 6, "rm": 5, "relief": 4, "ombre": 24}[passe]))
    paires = [(U.objet(f"bas_{p['nom']}", p["bas"]), p["hauts"], p["ecart"]) for p in L]
    a, vu = U.cuire(passe, paires, cote, essais)
    dit(passe, f"{vu.mean() * 100:.0f} % de l'image occupée")
    suf = f"-{opt['lot'].replace('/', 's')}" if "lot" in opt else ""
    np.savez(sortie / f"{classe}-{passe}{suf}.npz", a=a[..., :3].astype(np.float16), vu=vu)


def masque(classe, pieces, sortie, dit):
    """La découpe des sourcils et des cils, vue depuis la peau."""
    L, _ = legers(pieces)
    tete = next(p for p in L if p["nom"] == "tete")
    out = {}
    for m in pieces:
        if m["bas"] is None:
            a, vu = U.cuire("couleur", [(U.objet(f"masque_{m['nom']}", tete["bas"]), m["hauts"], 0.006)], COTE, 8, vide=False)
            out[m["nom"]] = (a[..., 0] * vu).astype(np.float16)
            dit("masque", m["nom"], f"{(out[m['nom']] > 0.3).mean() * 1e4:.1f} pour dix mille")
    np.savez(sortie / f"{classe}-masques.npz", **out)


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
    return {"pos": v[s], "nor": n[s], "uv": uv[un], "tri": inv.reshape(-1, 3), "w": w[s] / np.maximum(w[s].sum(1, keepdims=True), 1e-9), "teinte": np.full(len(s), p["teinte"].max()), "lueur": np.full(len(s), p["lueur"].max() if "lueur" in p else 0.0)}


def modele(L, parts, but):
    """Réunit les pièces ; `parts` : {pièce: triangles voulus}, 0 pour l'omettre ; le reste se partage ce qui manque."""
    dur = {p["nom"]: parts[p["nom"]] for p in L if p["nom"] in parts}
    libre = [p for p in L if p["nom"] not in dur]
    k = min(1.0, (but - sum(min(n, len(next(p for p in L if p["nom"] == q)["bas"]["tri"])) for q, n in dur.items())) / max(1, sum(len(p["bas"]["tri"]) for p in libre)))
    for p in L:
        p["bas"].setdefault("lueur", np.zeros(len(p["bas"]["pos"])))
    out = [reduit_modele(p["bas"], dur.get(p["nom"], int(len(p["bas"]["tri"]) * k))) for p in L if dur.get(p["nom"], 1) > 0]
    d = np.cumsum([0] + [len(p["pos"]) for p in out])
    return {c: np.concatenate([p[c] for p in out]) for c in ("pos", "nor", "uv", "w", "teinte", "lueur")} | {"tri": np.concatenate([p["tri"] + x for p, x in zip(out, d)])}


def images(classe, source, dest, dit, peinture=None, tailles=TAILLES):
    """Trois images par taille : couleur, relief, et (occlusion, rugosité, métal)."""
    from emballage import passe, reduit, srgb, webp

    P = {p: passe(source, classe, p) for p in ("couleur", "rm", "relief", "ombre")}
    if peinture:
        P["couleur"] = peinture(P["couleur"], np.load(source / f"{classe}-masques.npz"))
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
        if q == "haut":
            x["relief"] = webp(base.with_name(f"{base.name}-relief.webp"), n * 0.5 + 0.5, 90)
            x["orm"] = webp(base.with_name(f"{base.name}-orm.webp"), np.stack([o[..., 0], rm[..., 1], rm[..., 2]], -1), 86)
        else:
            x["relief"] = webp(base.with_name(f"{base.name}-relief.webp"), n * 0.5 + 0.5, 86)
        bilan[q] = x | {"memoire": round(len(x) * t * t * 4 * 4 / 3)}
        dit(q, bilan[q])
    (source / f"{classe}.json").write_text(json.dumps(bilan, indent=1))
    return bilan
