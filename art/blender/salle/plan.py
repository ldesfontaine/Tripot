"""
Le plan d'un lieu, lu dans packages/shared/src/games/theheist/maps.ts (scripts/theheist/volumes.ts l'écrit avant chaque construction).

- `passages` : les trous d'un mur. Percer une porte dans maps.ts suffit, l'habillage du mur s'ouvre tout seul.
- `meubles` : les volumes d'une sorte. Ceux qu'on connaît gardent leur rang, donc leur tirage au sort et leur image ; les nouveaux suivent.
- `Maconnerie` : murs, sols et plafonds face par face, pour ce qu'aucune main n'a dessiné. Rien de caché n'est bâti.
"""
import json
import math
from pathlib import Path

import numpy as np
from outils import X, Y, Z

PRES = 0.011


class Plan:
    """`zones` : ce que le modèle montre en plus des volumes communs aux deux zones."""

    def __init__(self, zones=(), fichier="/atelier/sortie/volumes.json"):
        v = json.loads(Path(fichier).read_text())
        self.tout = v
        self.volumes = v["commun"] + [s for z in zones for s in v[z]]
        self.pris = set()

    def ici(self, *looks):
        return [s for s in self.volumes if s["look"] in looks]

    def meubles(self, look, connus=(), zone=None, z0=None, cle=lambda s: (s["x0"], s["y0"], s["x1"], s["y1"])):
        """Les volumes de cette sorte, posés dans `zone` (x0, y0, x1, y1) et sur le sol `z0`. Rend les écritures connues, puis les nouvelles."""
        reste = {}
        for i, s in enumerate(self.volumes):
            x, y = (s["x0"] + s["x1"]) / 2, (s["y0"] + s["y1"]) / 2
            if s["look"] == look and i not in self.pris and (z0 is None or abs(s["z0"] - z0) < 0.05) and (zone is None or zone[0] <= x <= zone[2] and zone[1] <= y <= zone[3]):
                reste[i] = cle(s)
        rendu = []
        for c in connus:
            i = next((i for i, r in reste.items() if len(r) == len(c) and all(abs(p - q) < PRES for p, q in zip(r, c))), None)
            if i is None:
                print(f"  {look} {c} n'est plus dans maps.ts : retiré")
                continue
            del reste[i]
            self.pris.add(i)
            rendu.append(c)
        for i, r in reste.items():
            print(f"  nouveau : {look} {r}")
            self.pris.add(i)
            rendu.append(r)
        return rendu

    def passages(self, axe, plan, a, b, looks, z=0.0):
        """
        Les trous d'un mur qui court le long de `axe` ("x" ou "y"), à la cote `plan`, entre a et b : (début, fin, bas, haut).
        Un trou est ce qui manque entre deux pans pleins ; un appui le ferme par le bas, un linteau par le haut.
        """
        u, v = ("x", "y") if axe == "x" else ("y", "x")
        S = [s for s in self.ici(*looks) if s[v + "0"] < plan < s[v + "1"] and s[u + "1"] > a and s[u + "0"] < b and s["z1"] > z + 0.05]
        pleins = sorted((s[u + "0"], s[u + "1"]) for s in S if s["z0"] <= z + 0.05 and s["z1"] > z + 2.3)
        trous, ou = [], a
        for p, q in [*pleins, (b, b)]:
            if p > ou + 0.02:
                m = (ou + p) / 2
                la = [s for s in S if s[u + "0"] < m < s[u + "1"]]
                bas = max([s["z1"] - z for s in la if s["z0"] <= z + 0.05], default=0.0)
                haut = min([s["z0"] - z for s in la if s["z0"] > z + 0.05], default=math.inf)
                trous.append((ou, p, round(bas, 4), haut if haut == math.inf else round(haut, 4)))
            ou = max(ou, q)
        return trous

    def tremies(self, x0, y0, x1, y1, z, look="dalle"):
        """Les trous d'un plancher à la hauteur `z`."""
        S = [s for s in self.ici(look) if s["z0"] - 0.02 < z < s["z1"] + 0.02]
        xs = sorted({x0, x1} | {v for s in S for v in (s["x0"], s["x1"]) if x0 < v < x1})
        ys = sorted({y0, y1} | {v for s in S for v in (s["y0"], s["y1"]) if y0 < v < y1})
        vide = np.array([["trou" if not any(s["x0"] <= (a + b) / 2 <= s["x1"] and s["y0"] <= (c + d) / 2 <= s["y1"] for s in S) else "" for c, d in zip(ys, ys[1:])] for a, b in zip(xs, xs[1:])], object)
        return [(xs[a0], ys[b0], xs[a1], ys[b1]) for (a0, a1, b0, b1), _ in rectangles(vide)]


def dedans(p, boites):
    return any(all(b[i] - 0.02 <= p[i] <= b[i + 3] + 0.02 for i in range(3)) for b in boites)


def rectangles(nom):
    """Réunit les carreaux voisins de même habit."""
    nom = nom.copy()
    for a in range(nom.shape[0]):
        for b in range(nom.shape[1]):
            n = nom[a, b]
            if not n:
                continue
            b1 = b + 1
            while b1 < nom.shape[1] and nom[a, b1] == n:
                b1 += 1
            a1 = a + 1
            while a1 < nom.shape[0] and all(q == n for q in nom[a1, b:b1]):
                a1 += 1
            nom[a:a1, b:b1] = ""
            yield (a, a1, b, b1), n


class Maconnerie:
    """
    Les faces libres des volumes. `sorte(look, axe, sens, x, y, z)` choisit l'habit d'un carreau de face, dans `sortes` : feuille, teinte, maille ; vide, rien.
    `coupes` : cotes ajoutées en x, y et z, là où l'habit change. `bornes` : x0, y0, x1, y1, haut. `monte` : jusqu'où va un mur, selon son axe.
    `linteau(s)` : ce volume est-il un linteau de maps.ts, qui déborde d'un centimètre et mord de cinq dans les murs ? Ici il s'aligne.
    """

    def __init__(self, k, volumes, looks, sorte, sortes, coupes=([], [], []), bornes=(0, 0, 99, 99, 9), monte=lambda axe: 99, linteau=lambda s: False, taille=(99, 99)):
        self.k, self.looks, self.sorte, self.sortes, self.bornes, self.monte = k, looks, sorte, sortes, bornes, monte
        S = []
        for s in volumes:
            q = [s["x0"], s["y0"], s["z0"], s["x1"], s["y1"], s["z1"]]
            if linteau(s):
                a = 0 if q[3] - q[0] > q[4] - q[1] else 1
                q[a] += 0.05
                q[a + 3] -= 0.05
                q[1 - a] += 0.01
                q[4 - a] -= 0.01
            S.append((s["look"], q))
        g = [sorted({round(v, 3) for _, q in S for v in (q[a], q[a + 3])} | set(coupes[a])) for a in range(3)]
        g[0], g[1], g[2] = [v for v in g[0] if 0 <= v <= taille[0]], [v for v in g[1] if 0 <= v <= taille[1]], [-0.5, *g[2]]
        self.g = g = [np.array(v) for v in g]
        self.plein = np.full([len(v) - 1 for v in g], -1)
        # Sous tout, la terre.
        self.plein[:, :, 0] = 0
        for look, q in S:
            i = [(np.searchsorted(g[a], q[a] - 1e-3), np.searchsorted(g[a], q[a + 3] - 1e-3)) for a in range(3)]
            self.plein[i[0][0]:i[0][1], i[1][0]:i[1][1], i[2][0]:i[2][1]] = looks.index(look)

    def batit(self):
        g, (x0, y0, x1, y1, h1) = self.g, self.bornes
        mil = [(v[:-1] + v[1:]) / 2 for v in g]
        for axe in range(3):
            u, v = [(1, 2), (0, 2), (0, 1)][axe]
            A = np.moveaxis(self.plein, axe, 0)
            for i in range(len(A) - 1):
                for sens, ici, la in ((1, A[i], A[i + 1]), (-1, A[i + 1], A[i])):
                    vu = (ici >= 0) & (la < 0)
                    if not vu.any():
                        continue
                    h = g[axe][i + 1]
                    nom = np.full(vu.shape, "", object)
                    for a, b in zip(*np.nonzero(vu)):
                        c = [0.0, 0.0, 0.0]
                        c[axe], c[u], c[v] = h, mil[u][a], mil[v][b]
                        if x0 - 0.01 <= c[0] <= x1 + 0.01 and y0 - 0.01 <= c[1] <= y1 + 0.01 and c[2] <= h1:
                            nom[a, b] = self.sorte(self.looks[ici[a, b]], axe, sens, *c)
                    for (a0, a1, b0, b1), n in rectangles(nom):
                        self.pan(axe, sens, h, g[u][a0], g[u][a1], g[v][b0], g[v][b1], n)

    def pan(self, axe, sens, h, u0, u1, v0, v1, n):
        feuille, t, pas = self.sortes[n]
        if axe == 2:
            self.k.face((u0, v0, h) if sens > 0 else (u0, v1, h), X, Y if sens > 0 else -Y, u1 - u0, v1 - v0, feuille, (u0, v0 if sens > 0 else -v1 + 40), pas, teinte=t)
            return
        v1 = min(v1, self.monte(axe))
        if v1 <= v0:
            return
        d = X if axe == 1 else Y
        droite = (axe == 1) == (sens < 0)
        a = u0 if droite else u1
        self.k.face(np.array([a, h, v0]) if axe == 1 else np.array([h, a, v0]), d if droite else -d, Z, u1 - u0, v1 - v0, feuille, (u0 if droite else 60 - u1, v0), pas, teinte=t)


def neufs(volumes, looks, connu):
    """Les volumes que `connu` ne couvre pas : ni les mêmes, ni un morceau des mêmes."""
    boites = json.loads(Path(connu).read_text())
    dehors = []
    for s in volumes:
        if s["look"] not in looks:
            continue
        a, b = [s["x0"], s["y0"], s["z0"]], [s["x1"], s["y1"], s["z1"]]
        if not all(dedans([a[i] + (b[i] - a[i]) * t for i, t in enumerate((p, q, r))], boites) for p in (0, 0.5, 1) for q in (0, 0.5, 1) for r in (0, 0.5, 1)):
            dehors.append(s)
    return dehors


def batit_neuf(k, plan, looks, connu, bornes, sorte, sortes, coupes, bas=0.0, linteau=None):
    """
    Habille d'office ce qui est arrivé dans maps.ts depuis `connu` : les volumes neufs, l'envers d'un vieux mur que l'on voit maintenant, et le sol au-delà de
    `bornes` (x0, y0, x1, y1), l'intérieur dessiné à la main.
    """
    neuf = neufs(plan.volumes, looks, connu)
    if not neuf and len(plan.ici(*looks)) == len(json.loads(Path(connu).read_text())):
        return
    # Celui d'une entrée est coupé net dans un mur d'enceinte : il n'a rien à rentrer.
    linteau = linteau or (lambda s: s["look"] != "dalle" and s["z0"] > bas + 0.9 and min(s["x1"] - s["x0"], s["y1"] - s["y0"]) < 0.59)
    boites = [[s["x0"], s["y0"], s["z0"], s["x1"], s["y1"], s["z1"]] for s in neuf]
    x0, y0, x1, y1 = bornes
    tout = [min(s["x0"] for s in plan.ici(*looks)), min(s["y0"] for s in plan.ici(*looks)), max(s["x1"] for s in plan.ici(*looks)), max(s["y1"] for s in plan.ici(*looks))]

    def choisit(look, axe, sens, *c):
        dans, devant = list(c), list(c)
        dans[axe] -= 0.03 * sens
        devant[axe] += 0.03 * sens
        # Le bord du lieu n'a pas de dehors.
        if not (tout[0] < devant[0] < tout[2] and tout[1] < devant[1] < tout[3]):
            return ""
        dehors = not (x0 < devant[0] < x1 and y0 < devant[1] < y1)
        return sorte(look, axe, sens, *c) if dehors or c[2] > bas + 0.05 and dedans(dans, boites) else ""

    Maconnerie(k, plan.ici(*looks), looks, choisit, sortes, coupes, (*tout, 9), linteau=linteau).batit()


def encadre(k, plan, looks, connu, bornes, w, out, feuille, t=None, bas=0.0):
    """Un chambranle autour de chaque passage debout percé depuis `connu`, sauf sur les faces qu'une pièce dessinée à la main encadre déjà."""
    boites = json.loads(Path(connu).read_text())
    vieux = {tuple(round(v, 2) for v in b) for b in boites}
    x0, y0, x1, y1 = bornes
    S = plan.ici(*looks)
    bord = min(s["x0"] for s in S), min(s["y0"] for s in S), max(s["x1"] for s in S), max(s["y1"] for s in S)
    for s in S:
        q = [s["x0"], s["y0"], s["z0"], s["x1"], s["y1"], s["z1"]]
        lx, ly, h = q[3] - q[0], q[4] - q[1], q[2] - bas
        if not 1.5 < h < 3 or tuple(round(v, 2) for v in q) in vieux:
            continue
        l, e, m = max(lx, ly) / 2 - 0.05, min(lx, ly) / 2 - 0.01, [(q[0] + q[3]) / 2, (q[1] + q[4]) / 2]
        neuf = not dedans([*m, (q[2] + q[5]) / 2], boites)
        a = 1 if lx > ly else 0
        with k.pose(*m, bas, 0 if a else 90):
            for r in (0, 180):
                # La face tournée vers -y (ou vers +x, le mur tourné d'un quart), puis son envers.
                f = list(m)
                f[a] += (e + 0.1) * (-1 if a else 1) * (1 if r == 0 else -1)
                # Au-delà du lieu, c'est la rue : dehors/kit.py s'en charge.
                if not neuf and x0 < f[0] < x1 and y0 < f[1] < y1 or not (bord[0] < f[0] < bord[2] and bord[1] < f[1] < bord[3]):
                    continue
                with k.pose(rot=r):
                    for b, c in ((-l - w, -l), (l, l + w)):
                        k.baguette(b, c, 0, h, out, y=-e, feuille=feuille, dessus=feuille, teinte=t)
                    k.baguette(-l - w, l + w, h, h + w, out + 0.01, y=-e, feuille=feuille, dessus=feuille, teinte=t)
