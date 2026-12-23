"""
Le corps humain de départ : maillage, morphologies, poids et repères de MakeHuman (données CC0, voir SOURCES.md).
Lecteur écrit pour l'atelier : seules les données sont reprises, aucun code. Repère de l'atelier : x avant, y gauche, z haut, mètres.
"""

import gzip
import json
from pathlib import Path

import numpy as np

SRC = Path("/atelier/corps")
MPFB = SRC / "mpfb/depot/src/mpfb/data"
PACK = SRC / "mh-pack"

atelier = lambda v: np.stack([v[:, 2], v[:, 0], v[:, 1]], 1) / 10


def obj(chemin):
    """Lit un .obj : points, uv, faces [(sommets, uv)], groupe de chaque face."""
    v, vt, f, ft, gr, g = [], [], [], [], [], ""
    for l in open(chemin, encoding="utf8", errors="replace"):
        m = l.split()
        if not m:
            continue
        if m[0] == "v":
            v.append([float(x) for x in m[1:4]])
        elif m[0] == "vt":
            vt.append([float(x) for x in m[1:3]])
        elif m[0] == "g":
            g = m[1]
        elif m[0] == "f":
            q = [x.split("/") for x in m[1:]]
            f.append([int(x[0]) - 1 for x in q])
            ft.append([int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in q])
            gr.append(g)
    return np.array(v), np.array(vt) if vt else np.zeros((1, 2)), f, ft, gr


def cible(nom):
    """Une morphologie : (indices, déplacements)."""
    with gzip.open(MPFB / "targets" / f"{nom}.target.gz", "rt") as h:
        t = [l.split() for l in h if l.strip() and l[0] != "#"]
    return np.array([int(x[0]) for x in t], int), np.array([[float(y) for y in x[1:4]] for x in t]).reshape(-1, 3)


class Corps:
    def __init__(self, morpho, taille):
        """`morpho` : {morphologie: dose} ; un nom qui commence par « * » vaut pour les deux côtés. `taille` en mètres, pieds nus."""
        self.v, self.vt, self.f, self.ft, self.gr = obj(MPFB / "3dobjs/base.obj")
        for nom, k in morpho.items():
            d, _, n = nom.rpartition("/")
            for x in ([f"{d}/l-{n[1:]}", f"{d}/r-{n[1:]}"] if n[0] == "*" else [nom]):
                i, dv = cible(x)
                self.v[i] += dv * k
        self.v = atelier(self.v)
        g = json.load(open(MPFB / "mesh_metadata/basemesh_vertex_groups.json"))
        self.groupe = {k: np.concatenate([np.arange(a, b + 1) for a, b in r]) for k, r in g.items()}
        peau = self.v[self.groupe["body"]]
        bas, haut = peau[:, 2].min(), peau[:, 2].max()
        self.echelle = taille / (haut - bas)
        self.v = (self.v - (0, 0, bas)) * self.echelle
        w = json.load(open(MPFB / "rigs/standard/weights.game_engine.json"))["weights"]
        self.os = [b for b in w if w[b]]
        self.w = np.zeros((len(self.v), len(self.os)))
        for j, b in enumerate(self.os):
            for i, x in w[b]:
                self.w[i, j] = x
        s = self.w.sum(1, keepdims=True)
        self.w /= np.where(s > 0, s, 1)

    def joint(self, nom):
        return self.v[self.groupe["joint-" + nom]].mean(0)

    def faces(self, *groupes):
        return [i for i, g in enumerate(self.gr) if g in groupes]

    # --- Du corps MakeHuman à la pose de repos du jeu -------------------------------------------------------------

    def cadres(self):
        """Repère de chaque os dans la pose MakeHuman : origine, axes (x avant ou côté du pli, y gauche, z vers le parent)."""
        from mathutils import Vector

        j = lambda n: Vector(self.joint(n))
        rep = {}

        def cadre(os, at, haut, x):
            z = haut.normalized()
            y = z.cross(x).normalized()
            rep[os] = (at, np.array([y.cross(z), y, z]).T)

        for c, l in (("g", "l"), ("d", "r")):
            ep, co, po = j(f"{l}-shoulder"), j(f"{l}-elbow"), j(f"{l}-hand")
            pli = (po - co).normalized() - (co - ep).normalized()
            cadre(f"bras_{c}", ep, ep - co, pli)
            cadre(f"avantbras_{c}", co, co - po, pli)
            ind, maj, aur = (j(f"{l}-finger-{k}-1") for k in (2, 3, 5))
            cadre(f"main_{c}", po, po - (maj * 0.6 + ind * 0.2 + aur * 0.2), ind - aur)
            ha, ge, ch = j(f"{l}-upper-leg"), j(f"{l}-knee"), j(f"{l}-ankle")
            dev = Vector((1, 0, 0))
            cadre(f"cuisse_{c}", ha, ha - ge, dev)
            cadre(f"tibia_{c}", ge, ge - ch, dev)
            cadre(f"pied_{c}", ch, Vector((0, 0, 1)), j(f"{l}-foot-1") - ch)
            cadre(f"orteils_{c}", j(f"{l}-foot-1"), Vector((0, 0, 1)), j(f"{l}-foot-1") - ch)
        return rep

    def pose(self, semelle=0.025, reglage=None, points=None, poids=None):
        """Rend les points dans la pose de repos du jeu (ou `reglage`, rotations locales), et garde les poids sur nos os.
        `points`, `poids` : une autre surface, dans la pose MakeHuman."""
        from tripot.squelette import NOMS, RANG, REPOS, REPOS_MONDE, monde

        if reglage is not None:
            REPOS_MONDE = monde(REPOS | reglage)
        rep = self.cadres()
        M = {}
        base = np.array([-0.020, 0, semelle])
        for n in NOMS:
            if n in rep:
                at, a = rep[n]
                R = np.array(REPOS_MONDE[n].to_3x3())
                T = R @ a.T
                M[n] = (T, np.array(REPOS_MONDE[n].translation) - T @ np.array(at))
            else:
                M[n] = (np.eye(3), base)
        # Les clavicules suivent le tronc, à mi-chemin de l'épaule.
        noms = {"pelvis": "bassin", "spine_01": "dos", "spine_02": "torse", "spine_03": "torse", "neck_01": "cou", "head": "tete"}
        for c, l in (("g", "l"), ("d", "r")):
            noms |= {f"clavicle_{l}": f"epaule_{c}", f"upperarm_{l}": f"bras_{c}", f"lowerarm_{l}": f"avantbras_{c}", f"hand_{l}": f"main_{c}", f"thigh_{l}": f"cuisse_{c}", f"calf_{l}": f"tibia_{c}", f"foot_{l}": f"pied_{c}", f"ball_{l}": f"orteils_{c}"}
            for d in ("thumb", "index", "middle", "ring", "pinky"):
                noms |= {f"{d}_0{k}_{l}": f"main_{c}" for k in (1, 2, 3)}
        W = np.zeros((len(self.v), len(NOMS)))
        for k, b in enumerate(self.os):
            W[:, RANG[noms[b]]] += self.w[:, k]
        if poids is None:
            self.M, self.W, self.noms = M, W, noms
        v, W = (self.v, W) if points is None else (points, poids)
        out = np.zeros_like(v)
        for n in NOMS:
            w = W[:, RANG[n]]
            if w.max() <= 0:
                continue
            T, t = M[n]
            out += w[:, None] * (v @ T.T + t)
        return out

    def torsion(self):
        """Écart d'orientation entre l'avant-bras et la main, en degrés."""
        rep = self.cadres()
        return {c: np.degrees(np.arctan2(rep[f"avantbras_{c}"][1][:, 1] @ rep[f"main_{c}"][1][:, 0], rep[f"avantbras_{c}"][1][:, 0] @ rep[f"main_{c}"][1][:, 0])) for c in "gd"}

    def ajuste(self, dossier):
        """Pose une pièce du paquet (.mhclo) sur ce corps : points dans la pose MakeHuman, uv, faces, et poids."""
        d = PACK / dossier
        clo = next(d.glob("*.mhclo"))
        ech, lignes, suite = {}, [], False
        for l in open(clo, encoding="utf8"):
            m = l.split()
            if not m or m[0] == "#":
                continue
            if m[0] in ("x_scale", "y_scale", "z_scale"):
                ech[m[0][0]] = (int(m[1]), int(m[2]), float(m[3]))
            elif m[0] == "obj_file":
                fichier = d / m[1]
            elif m[0] == "verts":
                suite = True
            elif suite and m[0].lstrip("-").replace(".", "").isdigit():
                lignes.append([float(x) for x in m])
            elif suite:
                suite = False
        _, vt, f, ft, _ = obj(fichier)
        # Écarts mesurés dans le repère MakeHuman : x côté, y haut, z avant ; chez nous 1, 2, 0.
        axe = {"x": 1, "y": 2, "z": 0}
        k = {a: abs(self.v[i, axe[a]] - self.v[j, axe[a]]) / t for a, (i, j, t) in ech.items()}
        v, w = np.zeros((len(lignes), 3)), np.zeros((len(lignes), self.w.shape[1]))
        for n, l in enumerate(lignes):
            if len(l) == 1:
                v[n], w[n] = self.v[int(l[0])], self.w[int(l[0])]
                continue
            i, b = [int(x) for x in l[:3]], np.array(l[3:6])
            v[n] = b @ self.v[i] + (l[8] * k["z"], l[6] * k["x"], l[7] * k["y"])
            w[n] = np.clip(b, 0, None) @ self.w[i]
        return v, vt, f, ft, w / np.maximum(w.sum(1, keepdims=True), 1e-9)

    def nos_poids(self, w):
        """Des poids MakeHuman vers nos os."""
        from tripot.squelette import NOMS, RANG

        W = np.zeros((len(w), len(NOMS)))
        for k, b in enumerate(self.os):
            W[:, RANG[self.noms[b]]] += w[:, k]
        return W

    # --- Mains -----------------------------------------------------------------------------------------------------

    def plie_doigts(self, repos, cote, angles, pouce=(0, 0, 0)):
        """Ferme les doigts d'une main déjà en pose de repos. `angles` : {doigt 2 à 5: trois angles} en degrés, vers la paume.
        Rend aussi, par point, l'avancée le long du doigt (0 à la base, 1 par phalange), -1 hors des doigts."""
        from mathutils import Matrix, Vector

        l = "l" if cote == "g" else "r"
        T, t = self.M[f"main_{cote}"]
        J = lambda d, k: Vector(T @ self.joint(f"{l}-finger-{d}-{k}") + t)
        s = 1 if cote == "g" else -1
        from tripot.squelette import REPOS_MONDE

        paume = REPOS_MONDE[f"main_{cote}"].to_3x3() @ Vector((0, -s, 0))
        noms = {1: "thumb", 2: "index", 3: "middle", 4: "ring", 5: "pinky"}
        out = np.zeros_like(repos)
        reste = np.ones(len(repos))
        avance = np.full(len(repos), -1.0)
        for d, nom in noms.items():
            j = [J(d, k) for k in (1, 2, 3, 4)]
            M = Matrix.Identity(4)
            vise = paume if d > 1 else (paume * 0.55 + (J(2, 1) - J(5, 1)).normalized() * -0.35 + (J(3, 2) - J(3, 1)).normalized() * 0.2)
            for k in range(3):
                dir_ = (j[k + 1] - j[k]).normalized()
                axe = dir_.cross(vise).normalized()
                a = (angles[d] if d > 1 else pouce)[k]
                M = M @ (Matrix.Translation(j[k]) @ Matrix.Rotation(np.radians(a), 4, axe) @ Matrix.Translation(-j[k]))
                w = self.w[:, self.os.index(f"{nom}_0{k + 1}_{l}")]
                m = np.array(M)
                out += w[:, None] * (repos @ m[:3, :3].T + m[:3, 3])
                reste -= w
                ici = w > 0.35
                x = (repos - np.array(j[k])) @ np.array(dir_) / (j[k + 1] - j[k]).length
                avance[ici] = np.maximum(avance[ici], np.clip(x[ici], -0.5, 1) + k)
        return out + reste[:, None] * repos, avance
