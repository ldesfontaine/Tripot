"""
Écrit un glTF binaire compact : positions sur 16 bits, normales et effets sur 8, un seul tampon
(KHR_mesh_quantization, ni texture ni compression à décoder). Repère du jeu : y en haut, avant = +z.
"""

import json
import struct

import numpy as np

from .squelette import NOMS, PARENT, RANG, REPOS, REPOS_MONDE, LOCAL

# Matériaux connus du jeu ; `joueur` et `joueur_ombre` ne portent que leur ombre de contact.
MATIERES = ("mat", "neon", "joueur", "joueur_ombre")
FLOAT, SHORT, USHORT, BYTE, UBYTE = 5126, 5122, 5123, 5120, 5121
TYPES = {1: "SCALAR", 3: "VEC3", 4: "VEC4", 16: "MAT4"}


def jeu(v):
    """(x avant, y gauche, z haut) vers (x gauche, y haut, z avant)."""
    v = np.asarray(v, float)
    return np.stack([v[..., 1], v[..., 2], v[..., 0]], -1)


def quat(q):
    return [q.y, q.z, q.x, q.w]


class Glb:
    def __init__(self, nom):
        self.nom, self.bin, self.vues, self.acces = nom, bytearray(), [], []
        self.meshes, self.noeuds, self.racines, self.anims, self.skins = [], [], [], [], []
        self.stats = {}
        self.mats = []
        self.points = {}

    def donnees(self, a, comp, norm=False, cible=None, bornes=False, pas=0):
        a = np.ascontiguousarray(a)
        if a.ndim == 1:
            a = a[:, None]
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": a.nbytes}
        if cible:
            v["target"] = cible
        if pas:
            v["byteStride"] = pas
        n = pas // a.itemsize if pas else a.shape[1]
        self.bin += a.tobytes()
        self.vues.append(v)
        c = a.shape[1]
        x = {"bufferView": len(self.vues) - 1, "componentType": comp, "count": len(a), "type": TYPES.get({8: 3}.get(c, c), "VEC2")}
        if norm:
            x["normalized"] = True
        del n
        self.acces.append(x)
        return len(self.acces) - 1

    def maillage(self, nom, modele, os=False):
        """Un nœud, une primitive par matière."""
        tri = np.concatenate([q.tri + d for q, d in zip(modele.pieces, np.cumsum([0] + [len(q.v) for q in modele.pieces]))])
        pos = jeu(np.concatenate([q.v for q in modele.pieces]))
        nor = jeu(np.concatenate([q.n for q in modele.pieces]))
        col = np.clip(np.concatenate([q.c for q in modele.pieces]), 0, 1)
        fx = np.concatenate([q.fx for q in modele.pieces])
        nat = np.concatenate([np.full(len(q.v), getattr(q, "nature", 0)) for q in modele.pieces])
        lo, hi = pos.min(0), pos.max(0)
        ech = float((hi - lo).max() / 2 / 32767) or 1e-6
        mil = (hi + lo) / 2
        cols = [np.round((pos - mil) / ech), np.round(nor * 127), np.round(np.round(col * 511) / 511 * 65535), np.round(np.stack([fx[:, 1], fx[:, 0] / 4, fx[:, 2], nat / 255], 1) * 255)]
        if os:
            j, w = poids([x for q in modele.pieces for x in q.w])
            cols += [j, w]
        noms = np.concatenate([q.mat for q in modele.pieces])
        prims = []
        for nomM in MATIERES:
            t = tri[noms[tri[:, 0]] == nomM]
            if not len(t):
                continue
            tout = np.concatenate(cols, 1).astype(np.int32)
            uniq, inv = np.unique(tout[t.reshape(-1)], axis=0, return_inverse=True)
            idx = inv.reshape(-1).astype(np.uint16 if len(uniq) < 65536 else np.uint32)
            # Sommets dans l'ordre d'usage : mieux pour le cache de la carte et pour la compression HTTP.
            ordre, prem = np.unique(idx, return_index=True)
            rang = np.empty(len(uniq), int)
            rang[ordre[np.argsort(prem)]] = np.arange(len(uniq))
            uniq = uniq[np.argsort(rang)]
            idx = rang[idx].astype(idx.dtype)
            k, attr = 0, {}
            for nomA, n, comp, dt, norm, larg in [("POSITION", 3, SHORT, np.int16, False, 4), ("NORMAL", 3, BYTE, np.int8, True, 4), ("COLOR_0", 3, USHORT, np.uint16, True, 4), ("_EFFET", 4, UBYTE, np.uint8, True, 4)] + ([("JOINTS_0", 4, UBYTE, np.uint8, False, 4), ("WEIGHTS_0", 4, UBYTE, np.uint8, True, 4)] if os else []):
                a = np.zeros((len(uniq), larg), dt)
                a[:, :n] = uniq[:, k : k + n].astype(dt)
                k += n
                r = self.donnees(a, comp, norm, 34962, pas=a.nbytes // len(a))
                self.acces[r]["type"] = TYPES[n]
                if nomA == "POSITION":
                    self.acces[r]["min"], self.acces[r]["max"] = a[:, :3].min(0).tolist(), a[:, :3].max(0).tolist()
                attr[nomA] = r
            ind = self.donnees(idx, USHORT if idx.dtype == np.uint16 else 5125, cible=34963)
            prims.append({"attributes": attr, "indices": ind, "material": self.matiere(nomM)})
        self.meshes.append({"name": nom, "primitives": prims})
        n = {"name": nom, "mesh": len(self.meshes) - 1}
        if os:
            # Un maillage à squelette ignore le repère de son nœud : l'échelle passe dans les matrices inverses.
            n["skin"] = self.squelette(ech, mil)
        else:
            n["translation"], n["scale"] = [round(float(x), 6) for x in mil], [ech] * 3
        self.noeuds.append(n)
        self.racines.append(len(self.noeuds) - 1)
        self.stats[nom] = {"triangles": len(tri), "taille": [round(float(x), 3) for x in hi - lo], "bas": round(float(lo[1]), 3), "rayon": round(float(np.hypot(pos[:, 0], pos[:, 2]).max()), 3)}

    def maillage_image(self, nom, m):
        """Un nœud à squelette, coloré par une image : `m` a pos, nor, uv, w (poids sur nos os), teinte et tri."""
        pos, nor, tri = jeu(m["pos"]), jeu(m["nor"]), m["tri"]
        lo, hi = pos.min(0), pos.max(0)
        ech, mil = float((hi - lo).max() / 2 / 32767), (hi + lo) / 2
        w = np.where(m["w"] > 0.01, m["w"], 0)
        j = np.argsort(-w, 1)[:, :4]
        q = np.take_along_axis(w, j, 1)
        q = np.round(q / q.sum(1, keepdims=True) * 255).astype(int)
        q[:, 0] += 255 - q.sum(1)
        j = np.where(q > 0, j, 0)
        # L'image commence en haut dans glTF.
        uv = np.clip(np.stack([m["uv"][:, 0], 1 - m["uv"][:, 1]], -1), 0, 1)
        fx = np.zeros((len(pos), 4))
        fx[:, 0], fx[:, 1] = m["teinte"], m["lueur"] / 4
        cols = [((pos - mil) / ech, 3, np.int16, SHORT, "POSITION", False, 4), (nor * 127, 3, np.int8, BYTE, "NORMAL", True, 4), (uv * 65535, 2, np.uint16, USHORT, "TEXCOORD_0", True, 2),
                (fx * 255, 4, np.uint8, UBYTE, "_EFFET", True, 4), (j, 4, np.uint8, UBYTE, "JOINTS_0", False, 4), (q, 4, np.uint8, UBYTE, "WEIGHTS_0", True, 4)]
        tout = np.concatenate([np.round(c[0]) for c in cols], 1).astype(np.int32)
        uniq, inv = np.unique(tout, axis=0, return_inverse=True)
        idx = inv.reshape(-1)[tri]
        idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
        vus, prem = np.unique(idx, return_index=True)
        ordre = vus[np.argsort(prem)]
        rang = np.zeros(len(uniq), int)
        rang[ordre] = np.arange(len(ordre))
        uniq, idx = uniq[ordre], rang[idx].astype(np.uint16)
        k, attr = 0, {}
        for _, n, dt, comp, a_, norm, larg in cols:
            a = np.zeros((len(uniq), larg), dt)
            a[:, :n] = uniq[:, k : k + n]
            k += n
            r = self.donnees(a, comp, norm, 34962, pas=a.nbytes // len(a))
            self.acces[r]["type"] = {2: "VEC2", 3: "VEC3", 4: "VEC4"}[n]
            if a_ == "POSITION":
                self.acces[r]["min"], self.acces[r]["max"] = a[:, :3].min(0).tolist(), a[:, :3].max(0).tolist()
            attr[a_] = r
        self.meshes.append({"name": nom, "primitives": [{"attributes": attr, "indices": self.donnees(idx.reshape(-1), USHORT, cible=34963), "material": self.matiere("image")}]})
        self.noeuds.append({"name": nom, "mesh": len(self.meshes) - 1, "skin": self.squelette(ech, mil)})
        self.racines.append(len(self.noeuds) - 1)
        self.stats[nom] = {"triangles": len(idx), "taille": [round(float(x), 3) for x in hi - lo], "bas": round(float(lo[1]), 3), "rayon": 0}

    def point(self, nom, os, at, vers):
        """Point d'attache nommé, dans le repère de son os : le jeu en fait partir un tir ou un faisceau."""
        l = lambda v: [round(float(x), 4) for x in jeu(v)]
        self.points[nom] = {"os": os, "at": l(at), "vers": l(vers)}

    def matiere(self, nom):
        if nom not in self.mats:
            self.mats.append(nom)
        return self.mats.index(nom)

    def os(self):
        if getattr(self, "base", None) is None:
            self.base = len(self.noeuds)
            for n in NOMS:
                q = REPOS.get(n)
                x = {"name": n, "translation": [round(float(v), 5) for v in jeu(LOCAL[n])]}
                if q:
                    x["rotation"] = [round(v, 6) for v in quat(q)]
                enfants = [self.base + RANG[e] for e in NOMS if PARENT[e] == n]
                if enfants:
                    x["children"] = enfants
                self.noeuds.append(x)
            self.racines.append(self.base)
        return self.base

    def squelette(self, ech, mil):
        base = self.os()
        P = np.array([[0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float)
        D = np.diag([ech, ech, ech, 1.0])
        D[:3, 3] = mil
        inv = [(P @ np.array(REPOS_MONDE[n].inverted()) @ P.T @ D).T.reshape(16) for n in NOMS]
        self.skins.append({"joints": [base + i for i in range(len(NOMS))], "skeleton": base, "inverseBindMatrices": self.donnees(np.array(inv, np.float32), FLOAT)})
        return len(self.skins) - 1

    def animation(self, nom, clip):
        """Clip échantillonné à pas fixe ; une piste constante n'a qu'une clé."""
        base = self.os()
        rot, pos, ips = clip["rot"], clip["bassin"], clip["ips"]
        n = len(pos)
        temps = lambda k: self.donnees(np.arange(k, dtype=np.float32) / ips, FLOAT)
        plein = temps(n)
        self.acces[plein]["min"], self.acces[plein]["max"] = [0.0], [round((n - 1) / ips, 6)]
        seul = temps(1)
        self.acces[seul]["min"] = self.acces[seul]["max"] = [0.0]
        canaux, pistes = [], []

        def piste(os, chemin, a, comp, norm):
            fixe = np.abs(a.astype(float) - a[0]).max() <= (2 if norm else 1e-4)
            pistes.append({"input": seul if fixe else plein, "output": self.donnees(a[:1] if fixe else a, comp, norm), "interpolation": "LINEAR"})
            canaux.append({"sampler": len(pistes) - 1, "target": {"node": base + RANG[os], "path": chemin}})

        for os in NOMS[1:]:
            q = np.array([quat(r[os]) for r in rot])
            for i in range(1, n):
                if np.dot(q[i], q[i - 1]) < 0:
                    q[i] *= -1
            piste(os, "rotation", np.round(q * 32767).astype(np.int16), SHORT, True)
        piste("bassin", "translation", (jeu(np.array([p[:] for p in pos])) + jeu(LOCAL["bassin"])).astype(np.float32), FLOAT, False)
        self.anims.append({"name": nom, "channels": canaux, "samplers": pistes, "extras": clip["extras"]})

    def octets(self):
        while len(self.bin) % 4:
            self.bin.append(0)
        g = {
            "asset": {"version": "2.0", "generator": "Atelier Tripot"},
            "extensionsUsed": ["KHR_mesh_quantization"],
            "extensionsRequired": ["KHR_mesh_quantization"],
            "scene": 0,
            "scenes": [{"nodes": self.racines}],
            "nodes": self.noeuds,
            "materials": [{"name": n, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.8}} | ({"emissiveFactor": [1, 1, 1]} if n == "neon" else {}) for n in self.mats],
            "accessors": self.acces,
            "bufferViews": self.vues,
            "buffers": [{"byteLength": len(self.bin)}],
        }
        for cle, v in (("meshes", self.meshes), ("skins", self.skins), ("animations", self.anims)):
            if v:
                g[cle] = v
        if self.points:
            g["extras"] = {"points": self.points}
        if not self.meshes:
            del g["materials"], g["extensionsUsed"], g["extensionsRequired"]
        j = json.dumps(g, separators=(",", ":")).encode()
        j += b" " * (-len(j) % 4)
        return struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(self.bin)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)


def poids(liste):
    j, w = np.zeros((len(liste), 4), int), np.zeros((len(liste), 4), int)
    for i, p in enumerate(liste):
        p = {p: 1.0} if isinstance(p, str) else p or {"racine": 1.0}
        t = sorted(p.items(), key=lambda x: -x[1])[:4]
        s = sum(v for _, v in t)
        q = [round(v / s * 255) for _, v in t]
        q[0] += 255 - sum(q)
        for k, ((o, _), v) in enumerate(zip(t, q)):
            if v > 0:
                j[i, k], w[i, k] = RANG[o], v
    return j, w
