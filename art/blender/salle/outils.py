"""
Un maillage qui sait de quoi il est fait : chaque sommet porte sa feuille de matière et ses coordonnées dessus, en mètres.
Repère de la map : x est, y nord, z haut. Dans une pose, l'avant d'un panneau regarde -y, sa largeur suit +x.
"""
import math

import numpy as np

FEUILLES = ["tapis", "parquet", "boiserie", "velours", "ivoire", "portor", "noyer", "moulures", "damas", "caisson", "vitrail", "jeu"]
COTES = dict(tapis=(3, 3), parquet=(1.8, 1.8), boiserie=(1.2, 0.9), velours=(0.9, 0.9), ivoire=(2, 2), portor=(2, 2), noyer=(1, 1), moulures=(2, 1), damas=(0.8, 0.8), caisson=(2.4, 2.4), vitrail=(3.4, 3.4), jeu=(2, 2))
BANDES = dict(frise=(0.0, 0.2), chevron=(0.2, 0.32), oves=(0.32, 0.4), perles=(0.4, 0.46), cannelures=(0.46, 0.56), poli=(0.565, 0.595), mat=(0.605, 0.635), frange=(0.64, 0.80), bordure=(0.80, 1.0))
X, Y, Z = np.eye(3)
BLANC = (1.0, 1.0, 1.0)


def tourne(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


class Kit:
    def __init__(self):
        self.p, self.n, self.uv, self.lay, self.col, self.eff = [], [], [], [], [], []
        self.tri, self.fin = [], []
        self.nb = 0
        self.pile = [(np.eye(3), np.zeros(3))]
        #: Réglages courants : teinte, lueur (0 à 1), lampe qui la commande, éclairé par les lustres (haut de la salle), détail réservé aux crans hauts.
        self.teinte, self.lueur, self.haut, self.detail = BLANC, 0.0, False, False

    # --- Poses et réglages
    def pose(self, x=0, y=0, z=0, rot=0.0, penche=None):
        kit = self

        class P:
            def __enter__(s):
                r, t = kit.pile[-1]
                m = tourne(math.radians(rot))
                if penche is not None:
                    a, b = math.radians(penche[0]), math.radians(penche[1])
                    m = m @ np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]]) @ np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
                kit.pile.append((r @ m, t + r @ np.array([x, y, z], float)))

            def __exit__(s, *_):
                kit.pile.pop()
        return P()

    def avec(self, **k):
        kit = self

        class A:
            def __enter__(s):
                s.avant = {q: getattr(kit, q) for q in k}
                for q, v in k.items():
                    setattr(kit, q, v)

            def __exit__(s, *_):
                for q, v in s.avant.items():
                    setattr(kit, q, v)
        return A()

    # --- Écriture
    def mail(self, p, n, uv, feuille, tri, teinte=None):
        """Sommets (n, 3), normales, coordonnées en mètres, triangles."""
        r, t = self.pile[-1]
        p, n, uv, tri = np.asarray(p, float), np.asarray(n, float), np.asarray(uv, float), np.asarray(tri, int)
        self.p.append(p @ r.T + t)
        self.n.append(n @ r.T)
        self.uv.append(uv / np.array(COTES[feuille]))
        m = len(p)
        self.lay.append(np.full(m, FEUILLES.index(feuille)))
        c = np.asarray(self.teinte if teinte is None else teinte, float)
        self.col.append(np.broadcast_to(c, (m, 3)))
        self.eff.append(np.broadcast_to([self.lueur, 1.0 if self.haut else 0.0], (m, 2)))
        self.tri.append(tri + self.nb)
        self.fin.append(np.full(len(tri), self.detail))
        self.nb += m

    def face(self, o, du, dv, lu, lv, feuille, uv=(0, 0), pas=0, bande=None, teinte=None, couche=False):
        """Rectangle : coin `o`, largeur `lu` selon `du`, hauteur `lv` selon `dv` ; il regarde du × dv. `couche` : le fil suit la hauteur."""
        o, du, dv = (np.asarray(q, float) for q in (o, du, dv))
        if lu < 1e-4 or lv < 1e-4:
            return
        nu, nv = (max(1, round(lu / pas)), max(1, round(lv / pas))) if pas else (1, 1)
        s, t = np.meshgrid(np.linspace(0, lu, nu + 1), np.linspace(0, lv, nv + 1))
        s, t = s.ravel(), t.ravel()
        p = o + s[:, None] * du + t[:, None] * dv
        if bande:
            b0, b1 = BANDES[bande]
            w = np.stack([s + uv[0], b0 + (b1 - b0) * (0.02 + 0.96 * t / lv)], 1)
        else:
            w = np.stack([t + uv[0], s + uv[1]] if couche else [s + uv[0], t + uv[1]], 1)
        n = np.cross(du, dv)
        i = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)[None]).ravel()
        tri = np.concatenate([np.stack([i, i + 1, i + nu + 2], 1), np.stack([i, i + nu + 2, i + nu + 1], 1)])
        self.mail(p, np.broadcast_to(n / np.linalg.norm(n), p.shape), w, "moulures" if bande else feuille, tri, teinte)

    def pave(self, x0, y0, z0, x1, y1, z1, feuille="noyer", bande=None, sans="", pas=0, teinte=None, uv=None):
        """Boîte. `sans` : faces omises parmi x- x+ y- y+ z- z+. Le fil suit le grand côté de chaque face."""
        lx, ly, lz = x1 - x0, y1 - y0, z1 - z0
        uv = uv or (round((x0 * 3.7 + y0 * 1.9) % 1, 3), round((z0 * 2.3 + x0) % 1, 3))
        F = {"y-": ((x0, y0, z0), X, Z, lx, lz), "y+": ((x1, y1, z0), -X, Z, lx, lz), "x-": ((x0, y1, z0), -Y, Z, ly, lz), "x+": ((x1, y0, z0), Y, Z, ly, lz), "z+": ((x0, y0, z1), X, Y, lx, ly), "z-": ((x0, y1, z0), X, -Y, lx, ly)}
        for nom, (o, du, dv, a, b) in F.items():
            if nom in sans.split():
                continue
            self.face(o, du, dv, a, b, feuille, uv, pas, bande, teinte, couche=b > a and feuille == "noyer")

    def baguette(self, x0, x1, z0, z1, out, bande=None, feuille="noyer", dessus="noyer", y=0.0, bouts=True, pas=0, biais=0.35, teinte=None):
        """Moulure en saillie de `out` devant le plan y : une face, un dessus et un dessous en biais, deux bouts."""
        l, h = x1 - x0, z1 - z0
        b = min(out * biais, h * 0.3)
        self.face((x0, y - out, z0 + b), X, Z, l, h - 2 * b, feuille, (x0, z0), pas, bande, teinte)
        bd = "poli" if bande in ("poli", "mat", "perles", "oves", "chevron", "cannelures", "frise") else None
        for a, c in (((x0, y, z0), (x0, y - out, z0 + b)), ((x0, y - out, z1 - b), (x0, y, z1))):
            a, c = np.array(a, float), np.array(c, float)
            d = c - a
            m = np.linalg.norm(d)
            self.face(a, X, d / m, l, m, dessus if not bd else feuille, (x0, z0), pas, bd, teinte)
        if bouts:
            for x, s in ((x0, -1), (x1, 1)):
                q = np.array([(x, y, z0), (x, y - out, z0 + b), (x, y - out, z1 - b), (x, y, z1)], float)
                w = np.stack([q[:, 1], q[:, 2]], 1)
                if bd:
                    w = np.stack([q[:, 2], np.full(4, 0.58)], 1)
                self.mail(q, np.broadcast_to((s, 0, 0), (4, 3)), w, "moulures" if bd else dessus, [(0, 1, 2), (0, 2, 3)] if s < 0 else [(0, 2, 1), (0, 3, 2)], teinte)

    def tour(self, profil, seg=16, feuille="noyer", bande=None, vif=50, a0=0.0, a1=math.tau, cannelures=0, creuse=0.0, teinte=None, plat=False):
        """Pièce tournée : profil (rayon, hauteur) de bas en haut, extérieur à droite. `cannelures` : nombre de creux tout autour. `plat` : facettes."""
        P = np.array(profil, float)
        d = np.diff(P, axis=0)
        L = np.linalg.norm(d, axis=1)
        N = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(L, 1e-9)[:, None]
        plein = abs(a1 - a0 - math.tau) < 1e-6
        m = max(seg, cannelures * 4) if cannelures else seg
        a = np.linspace(a0, a1, m + 1)
        co, si = np.cos(a), np.sin(a)
        k = np.cos(a * cannelures) * 0.5 - 0.5 if cannelures else np.zeros(m + 1)
        dk = -np.sin(a * cannelures) * 0.5 * cannelures if cannelures else np.zeros(m + 1)
        cum = np.concatenate([[0], np.cumsum(L)])
        rm = P[:, 0].max()
        for i in range(len(d)):
            if L[i] < 1e-6:
                continue
            n0 = n1 = N[i]
            if i and N[i] @ N[i - 1] > math.cos(math.radians(vif)):
                n0 = N[i] + N[i - 1]
            if i < len(d) - 1 and N[i] @ N[i + 1] > math.cos(math.radians(vif)):
                n1 = N[i] + N[i + 1]
            pts, nor, uv = [], [], []
            for (r, z), n, s in ((P[i], n0, cum[i]), (P[i + 1], n1, cum[i + 1])):
                n = n / np.linalg.norm(n)
                rr = r + creuse * k * min(1, r / 0.05)
                pts.append(np.stack([rr * co, rr * si, np.full(m + 1, z)], 1))
                t = np.stack([n[0] * co, n[0] * si, np.full(m + 1, n[1])], 1)
                if cannelures and r > 0.01:
                    t = t - (creuse * dk / r)[:, None] * np.stack([-si, co, np.zeros(m + 1)], 1)
                nor.append(t / np.linalg.norm(t, axis=1, keepdims=True))
                if bande:
                    b0, b1 = BANDES[bande]
                    uv.append(np.stack([(a - a0) * rm, np.full(m + 1, b0 + (b1 - b0) * (0.02 + 0.96 * s / cum[-1]))], 1))
                else:
                    uv.append(np.stack([np.full(m + 1, s), (a - a0) * rm], 1) if feuille == "noyer" else np.stack([(a - a0) * rm, np.full(m + 1, s)], 1))
            j = np.arange(m)
            tri = np.concatenate([np.stack([j, j + 1, j + m + 2], 1), np.stack([j, j + m + 2, j + m + 1], 1)])
            pts, nor, uv = np.concatenate(pts), np.concatenate(nor), np.concatenate(uv)
            garde = [t for t in tri if np.linalg.norm(np.cross(pts[t[1]] - pts[t[0]], pts[t[2]] - pts[t[0]])) > 1e-10]
            if not garde:
                continue
            if plat:
                for t in garde:
                    q = pts[t]
                    nn = np.cross(q[1] - q[0], q[2] - q[0])
                    self.mail(q, np.broadcast_to(nn / np.linalg.norm(nn), (3, 3)), uv[t], "moulures" if bande else feuille, [(0, 1, 2)], teinte)
            else:
                self.mail(pts, nor, uv, "moulures" if bande else feuille, garde, teinte)
        del plein

    def tube(self, pts, r, seg=6, feuille="noyer", bande="poli", teinte=None):
        """Tige qui suit des points."""
        P = np.array(pts, float)
        T = np.gradient(P, axis=0)
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        ref = Z if abs(T[0][2]) < 0.9 else X
        a = np.linspace(0, math.tau, seg + 1)
        r = np.broadcast_to(r, len(P))
        A = np.cross(T, ref)
        A /= np.maximum(np.linalg.norm(A, axis=1, keepdims=True), 1e-9)
        B = np.cross(T, A)
        n = np.cos(a)[None, :, None] * A[:, None] + np.sin(a)[None, :, None] * B[:, None]
        p = P[:, None] + n * r[:, None, None]
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        b0, b1 = BANDES[bande] if bande else (0, 0.05)
        uv = np.stack(np.broadcast_arrays(s[:, None], (b0 + (b1 - b0) * (0.1 + 0.8 * np.abs(a / math.pi - 1)))[None]), -1)
        i = (np.arange(len(P) - 1)[:, None] * (seg + 1) + np.arange(seg)[None]).ravel()
        q = seg + 1
        tri = np.concatenate([np.stack([i, i + 1, i + q + 1], 1), np.stack([i, i + q + 1, i + q], 1)])
        self.mail(p.reshape(-1, 3), n.reshape(-1, 3), uv.reshape(-1, 2), "moulures" if bande else feuille, tri, teinte)

    def nappe(self, p, uv, feuille, bande=None, double=False, teinte=None, lisse=True):
        """Surface en grille (m, n, 3), normales lissées ; elle regarde ∂n × ∂m."""
        p = np.asarray(p, float)
        gm, gn = np.gradient(p, axis=0), np.gradient(p, axis=1)
        n = np.cross(gn, gm)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        m, q = p.shape[:2]
        i = (np.arange(m - 1)[:, None] * q + np.arange(q - 1)[None]).ravel()
        tri = np.concatenate([np.stack([i, i + 1, i + q + 1], 1), np.stack([i, i + q + 1, i + q], 1)])
        uv = np.asarray(uv, float)
        f = "moulures" if bande else feuille
        self.mail(p.reshape(-1, 3), n.reshape(-1, 3), uv.reshape(-1, 2), f, tri, teinte)
        if double:
            self.mail(p.reshape(-1, 3), -n.reshape(-1, 3), uv.reshape(-1, 2), f, tri[:, ::-1], teinte)

    def drape(self, x0, x1, z0, z1, y=0.0, pli=0.13, creux=0.035, frange=0.1, feuille="velours", seg=4, teinte=(0.9, 0.9, 0.9)):
        """Tenture à plis devant le plan y, frange dorée en bas."""
        l = x1 - x0
        n = max(2, round(l / pli))
        m = n * seg
        s = np.linspace(0, 1, m + 1)
        f = np.abs(np.sin(s * n * math.pi)) ** 0.8
        irr = 0.75 + 0.25 * np.sin(s * n * 1.7 + x0 * 5)
        zs = [z0 + frange, z0 + (z1 - z0) * 0.5, z1]
        P = np.stack([np.stack([x0 + s * l, y - 0.006 - creux * f * irr * a, np.full(m + 1, z)], 1) for z, a in zip(zs, (1.0, 0.9, 0.55))])
        # Le capiton de la feuille ne va pas sur un tombé : on n'en lit qu'une bande unie, au flanc d'un losange.
        uv = np.stack([np.stack([0.03 + 0.05 * f, np.full(m + 1, 0.075 + 0.02 * k)], 1) for k in range(3)])
        self.nappe(P, uv, feuille, teinte=teinte)
        if frange:
            b0, b1 = BANDES["frange"]
            Q = np.stack([np.stack([x0 + s * l, y - 0.012 - creux * f * irr * 1.05, np.full(m + 1, z)], 1) for z in (z0, z0 + frange * 1.15)])
            self.nappe(Q, np.stack([np.stack([s * l * 1.3, np.full(m + 1, b)], 1) for b in (b0 + 0.003, b1 - 0.003)]), "moulures", bande="frange")

    def reuni(self):
        m = dict(p=np.concatenate(self.p), n=np.concatenate(self.n), uv=np.concatenate(self.uv), lay=np.concatenate(self.lay), col=np.concatenate(self.col), eff=np.concatenate(self.eff), tri=np.concatenate(self.tri), fin=np.concatenate(self.fin))
        # Un triangle qui tourne à l'inverse de ses normales ne se voit que de derrière.
        a, b, c = (m["p"][m["tri"][:, i]] for i in range(3))
        f = np.cross(b - a, c - a)
        l = np.linalg.norm(f, axis=1)
        dos = (f * m["n"][m["tri"]].mean(1)).sum(1) < -0.2 * l
        if dos.any():
            print(f"  {int(dos.sum())} triangles à l'envers, sur {len(l)} ; par feuille : " + ", ".join(f"{FEUILLES[q]} {n}" for q, n in enumerate(np.bincount(m["lay"][m["tri"][dos, 0]])) if n))
        return m
