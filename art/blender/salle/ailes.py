"""
Les ailes du casino sous la mezzanine : machines à l'ouest, bar à l'est, couloir de service, salle du coffre et réserves au nord.
Même fabrique et mêmes feuilles que la salle ; les pièces de service sont plus sobres. Volumes de maps.ts, aucune lumière cuite.
"""
import math

import numpy as np

import entree as E
import kit as K
from outils import X, Y, Z

#: Les pièces, pour savoir laquelle reçoit un meuble de maps.ts. Le coffre passe avant les réserves, qui l'entourent.
MACHINES, BAR, COULOIR, COFFRE, RESERVES, ETAGE = (0, 8, 12, 28), (34, 8, 46, 28), (0, 28, 46, 31), (17, 31, 29, 40), (0, 31, 46, 40), (0, 0, 46, 31.1)


def meubles(look, connus, zone, z0=0):
    return K.PLAN.meubles(look, connus, zone, z0)


ENDUIT, SOMBRE = (0.50, 0.44, 0.37), (0.55, 0.50, 0.46)


def tapis(x0, y0, x1, y1):
    k = K.k
    h, e, w = 0.004, 0.10, 0.34
    k.face((x0, y0, h), X, Y, x1 - x0, y1 - y0, "tapis", (x0, y0), pas=1.1)
    for y in (y0 + e, y1 - e - w):
        k.face((x0, y, h + 0.003), X, Y, x1 - x0, w, "moulures", (x0, 0), bande="bordure", pas=2.4)
    for x in (x0 + e, x1 - e - w):
        k.face((x, y1, h + 0.0035), -Y, X, y1 - y0, w, "moulures", (y0, 0), bande="bordure", pas=2.4)


def dalles(x0, y0, x1, y1, teinte, pas=1.1):
    """Sol de service : la pierre de la salle, ternie, et ses joints de portor."""
    k = K.k
    k.face((x0, y0, 0.004), X, Y, x1 - x0, y1 - y0, "ivoire", (x0 * 0.3, y0 * 0.7), pas=pas, teinte=teinte)
    for x, l in ((x0, 1), (x1 - 0.14, 1)):
        k.face((x, y1, 0.006), -Y, X, y1 - y0, 0.14, "portor", (0, x), pas=2.2)
    for y in (y0, y1 - 0.14):
        k.face((x0, y, 0.006), X, Y, x1 - x0, 0.14, "portor", (0, y), pas=2.2)


def mur_service(rot, l, orig, portes, nus):
    """Le côté du personnel : boiserie peinte jusqu'à hauteur d'épaule, enduit crème au-dessus, un filet de laiton terni entre les deux."""
    k = K.k
    with k.pose(*orig, 0, rot):
        haut = [(p - 0.12, q + 0.12) for p, q, _ in portes] + [(p, q) for p, q, z in nus if z > 1.5]
        bas = [(p - 0.03, q + 0.03) for p, q, z in nus if z < 1.5]
        for x0, x1 in K.vides(0, l, haut + bas):
            k.baguette(x0, x1, 0, 0.12, 0.022, feuille="portor", dessus="portor", pas=2.4)
            n, w = K.travees(x1 - x0, 1.2)
            for i in range(n):
                k.face((x0 + i * w, -0.010, 0.12), X, Z, w, 1.02, "boiserie", (0, 0), teinte=SOMBRE)
        for x0, x1 in K.vides(0, l, haut):
            k.baguette(x0, x1, 1.14, 1.20, 0.028, bande="mat", pas=2.4)
            k.face((x0, -0.0125, 1.20), X, Z, x1 - x0, 1.86, "ivoire", (x0, 0.4), pas=1.3, teinte=ENDUIT)
        k.baguette(0, l, 3.06, 3.16, 0.03, bande="chevron", pas=2.4, teinte=(0.7, 0.66, 0.6))
        k.baguette(0, l, 3.16, E.H0 - 0.012, 0.055, pas=2.4)
        for p, q, z1 in portes:
            k.face((p + 0.006, 0.0, 0), Y, Z, 0.30, z1, "noyer", (0.1, 0), couche=True)
            k.face((q - 0.006, 0.30, 0), -Y, Z, 0.30, z1, "noyer", (0.5, 0), couche=True)
            k.face((p, 0.30, z1 - 0.006), X, -Y, q - p, 0.30, "noyer", (p, 0.2), pas=1.0)
            for u in (p - 0.12, q):
                k.baguette(u, u + 0.12, 0.0, z1, 0.045)
                k.baguette(u - 0.005, u + 0.125, 0.0, 0.20, 0.055, feuille="portor", dessus="portor")
            k.baguette(p - 0.14, q + 0.14, z1, z1 + 0.13, 0.055)
            k.baguette(p - 0.16, q + 0.16, z1 + 0.13, z1 + 0.16, 0.070, bande="mat")
            if z1 + 0.16 < 3.0:
                k.face((p - 0.12, -0.006, z1 + 0.16), X, Z, q - p + 0.24, 3.06 - z1 - 0.16, "ivoire", (p, 0.4), teinte=ENDUIT)


def mur_coffre(rot, l, orig, portes, nus):
    """La salle du coffre : du portor du sol au plafond, serti de laiton, et des disques comme des portes de coffre."""
    k = K.k
    with k.pose(*orig, 0, rot):
        haut = [(p - 0.14, q + 0.14) for p, q, _ in portes] + [(p, q) for p, q, z in nus if z > 1.5]
        for x0, x1 in K.vides(0, l, haut):
            bas = [(p - 0.03, q + 0.03) for p, q, z in nus if z < 1.5 and p < x1 and q > x0]
            for a, b in K.vides(x0, x1, bas):
                k.baguette(a, b, 0, 0.14, 0.03, feuille="portor", dessus="portor", pas=2.4)
                k.face((a, -0.008, 0.14), X, Z, b - a, 0.92, "portor", (a, 0), pas=1.6)
            k.face((x0, -0.008, 1.06), X, Z, x1 - x0, 1.86, "portor", (x0, 1), pas=1.6)
            n, w = K.travees(x1 - x0, 1.9)
            for i in range(n + 1):
                u = min(max(x0 + i * w, x0 + 0.02), x1 - 0.02)
                if not any(p < u < q for p, q in bas):
                    k.baguette(u - 0.018, u + 0.018, 0.14, 2.92, 0.022, bande="poli", bouts=False)
            for z in (1.06, 2.60):
                k.baguette(x0, x1, z, z + 0.03, 0.020, bande="poli", bouts=False, pas=2.4)
            with k.avec(detail=True):
                for i in range(n):
                    u = x0 + (i + 0.5) * w
                    if w > 1.2 and not any(p - 0.4 < u < q + 0.4 for p, q in bas):
                        with k.pose(u, -0.008, 1.84, penche=(90, 0)):
                            k.tour([(0.42, 0), (0.42, 0.012), (0.385, 0.018), (0.385, 0.006)], 28, bande="poli")
        k.baguette(0, l, 2.92, 3.14, 0.07, bande="frise", pas=2.4)
        k.baguette(0, l, 3.14, 3.22, 0.10, bande="oves", pas=2.4)
        k.baguette(0, l, 3.22, E.H0 - 0.012, 0.13, pas=2.4)
        for p, q, z1 in portes:
            for u in (p - 0.14, q):
                k.baguette(u, u + 0.14, 0.0, z1, 0.05, bande="mat")
            k.baguette(p - 0.16, q + 0.16, z1, z1 + 0.14, 0.065, bande="chevron")
            k.face((p + 0.006, 0.0, 0), Y, Z, 0.30, z1, "portor", (0.1, 0))
            k.face((q - 0.006, 0.30, 0), -Y, Z, 0.30, z1, "portor", (0.5, 0))
            k.face((p, 0.30, z1 - 0.006), X, -Y, q - p, 0.30, "portor", (p, 0.2), pas=1.0)
            k.face((p - 0.14, -0.008, z1 + 0.14), X, Z, q - p + 0.28, 2.92 - z1 - 0.14, "portor", (p, 0.4))


# --- Machines -----------------------------------------------------------------------------------------------
RANGEES = [(3.6, 11.8, 8.6, 12.2), (3.6, 16.2, 8.6, 16.6), (3.6, 20.6, 8.6, 21.0), (3.6, 24.8, 8.6, 25.2)]
LAQUES = [(1.0, 0.42, 0.40), (0.50, 0.42, 0.52), (0.95, 0.80, 0.55), (0.42, 0.36, 0.36)]


def machine(g):
    """Une machine à sous, vue de face : socle, plateau à boutons, trois rouleaux arrêtés, un fronton en éventail, un bras. 71 cm de large."""
    k = K.k
    r = np.random.default_rng(900 + g)
    a, y = 0.33, -0.2
    laque = LAQUES[g % 4]
    k.face((-a, y + 0.02, 0.10), X, Z, 2 * a, 0.50, "velours", (0, 0), teinte=laque)
    k.baguette(-a + 0.05, a - 0.05, 0.16, 0.19, 0.010, y=y + 0.02, bande="poli", bouts=False)
    # Bac à jetons, plateau incliné, boutons.
    k.pave(-0.17, y - 0.030, 0.42, 0.17, y + 0.02, 0.47, "moulures", bande="poli", sans="z- y+")
    k.nappe(np.array([[(-a, y - 0.035, 0.60), (a, y - 0.035, 0.60)], [(-a, y + 0.055, 0.69), (a, y + 0.055, 0.69)]])[::-1], np.array([[(0, 0), (0.66, 0)], [(0, 0.12), (0.66, 0.12)]])[::-1], "noyer", double=True)
    k.pave(-a, y - 0.035, 0.57, a, y + 0.03, 0.60, "moulures", bande="poli", sans="z- y+")
    for i in range(4):
        with k.avec(detail=True), k.pose(-0.18 + 0.12 * i, y + 0.008, 0.645, 0, (-45, 0)):
            k.tour([(0.020, 0), (0.020, 0.008), (0.014, 0.014), (0, 0.015)], 8, "ivoire", teinte=(1.0, 0.45, 0.35) if i == 3 else (1.0, 0.85, 0.6))
    # La vitre : trois rouleaux d'ivoire dans un cadre de laiton.
    k.face((-a, y + 0.055, 0.69), X, Z, 2 * a, 0.33, "portor", (g * 0.3, 0.2))
    k.pave(-0.25, y + 0.035, 0.74, 0.25, y + 0.055, 0.965, "moulures", bande="mat", sans="y+ z-")
    for i in range(3):
        u = -0.225 + 0.155 * i
        k.face((u, y + 0.033, 0.762), X, Z, 0.14, 0.18, "ivoire", (0.1 * i, 0.2), teinte=(1.15, 1.08, 0.95))
        # Sept, cerises ou barre : la feuille des jetons en porte le dessin.
        q = int(r.integers(0, 6))
        c, d = 1.5 + (q % 4) * 0.125, 1.5 + (q // 4) * 0.125
        k.mail([(u + 0.02, y + 0.031, 0.80), (u + 0.12, y + 0.031, 0.80), (u + 0.12, y + 0.031, 0.90), (u + 0.02, y + 0.031, 0.90)], np.broadcast_to((0, -1, 0), (4, 3)), [(c, d), (c + 0.125, d), (c + 0.125, d + 0.125), (c, d + 0.125)], "jeu", [(0, 1, 2), (0, 2, 3)])
    # Fronton.
    k.face((-a, y + 0.02, 1.02), X, Z, 2 * a, 0.22, "velours", (0.3, 0.3), teinte=laque)
    k.baguette(-a, a, 1.015, 1.04, 0.022, y=y + 0.02, bande="perles", bouts=False)
    with k.pose(0, y + 0.012, 1.055):
        with k.avec(detail=True):
            K.eventail(0.20, 0.17, 7, 0.014)
    for s in (-1, 1):
        k.baguette(s * (a + 0.012) - 0.014, s * (a + 0.012) + 0.014, 0.10, 1.25, 0.012, y=y, bande="poli", bouts=False)
    # Le bras, à droite.
    with k.avec(detail=True):
        k.tube([(a - 0.03, y + 0.03, 0.80), (a - 0.03, y - 0.03, 0.84), (a - 0.03, y - 0.045, 1.02)], 0.008, 6)
        with k.pose(a - 0.03, y - 0.045, 1.02):
            k.tour([(0.004, 0), (0.022, 0.012), (0.022, 0.028), (0, 0.042)], 8, "velours", teinte=(1.4, 0.4, 0.35))


def rangee(x0, y0, x1, y1, g):
    k = K.k
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        a, e, h = (x1 - x0) / 2, (y1 - y0) / 2, 1.3
        k.pave(-a - 0.01, -e - 0.01, 0, a + 0.01, e + 0.01, 0.10, "portor", sans="z-", pas=2.5)
        k.pave(-a - 0.02, -e - 0.02, 1.25, a + 0.02, e + 0.02, h, "moulures", bande="chevron", sans="z- z+", pas=2.5)
        k.face((-a - 0.02, -e - 0.02, h), X, Y, 2 * a + 0.04, 2 * e + 0.04, "noyer", (0.2, 0.1), pas=2.5)
        k.pave(-a, -e + 0.07, 0.10, a, e - 0.07, 1.25, sans="z- z+", pas=2.5, teinte=(0.4, 0.36, 0.34))
        for s in (90, -90):
            with k.pose(rot=s):
                K.soubassement(-e, e, 0.10, 1.25, a, 0.4)
        n = 7
        for s in (0, 180):
            with k.pose(rot=s):
                for i in range(n):
                    with k.pose(-a + (i + 0.5) * 2 * a / n, 0):
                        machine(g * 14 + i + (7 if s else 0))


def machines():
    E.pourtour(0.6, 8.15, 11.85, 27.85, {"e": [(15.5, 18.6, 1.12), (18.6, 21.6, 3.4)]}, E.mur)
    tapis(0.6, 8.15, 11.85, 27.85)
    E.plafond(0.6, 8.15, 11.85, 27.85)
    for g, r in enumerate(meubles("rangee", RANGEES, MACHINES)):
        rangee(*r, g)
    for i in meubles("ilot", [(1.9, 14.6, 2.5, 17.4)], MACHINES):
        K.ilot(*i)


# --- Bar ----------------------------------------------------------------------------------------------------
def comptoir_bar():
    """Douze mètres de noyer et de portor en équerre : tableaux de velours entre des pilastres, barre au pied, zinc de laiton."""
    k = K.k
    h = 1.1

    def flanc(l, x, y, rot, public):
        """Un flanc de longueur l, vu de face."""
        with k.pose(x, y, 0, rot):
            n, w = K.travees(l, 1.2)
            k.baguette(0, l, 0, 0.14, 0.02, feuille="portor", dessus="portor", pas=2.4)
            k.baguette(0, l, 0.92, 1.0, 0.020, bande="chevron", bouts=False, pas=2.4)
            for i in range(n):
                if public:
                    K.panneau_velours(i * w + 0.05, (i + 1) * w - 0.05, 0.18, 0.88, 0.004)
                    k.baguette(i * w + 0.05, (i + 1) * w - 0.05, 0.86, 0.92, 0.014, bouts=False)
                    k.baguette(i * w + 0.05, (i + 1) * w - 0.05, 0.14, 0.18, 0.014, bouts=False)
                else:
                    K.cadre(i * w, (i + 1) * w, 0.14, 0.92, 0.006, 1.2, 0.9, "boiserie")
            for i in range(n + 1):
                u = min(max(i * w, 0.05), l - 0.05)
                k.baguette(u - 0.05, u + 0.05, 0.14, 0.92, 0.035)
                if public:
                    k.baguette(u - 0.014, u + 0.014, 0.20, 0.86, 0.043, bande="poli", bouts=False)
            k.baguette(-0.04, l + 0.04, 1.0, 1.03, 0.045, bande="poli", bouts=False, pas=2.4)
            k.baguette(-0.05, l + 0.05, 1.03, h, 0.05, feuille="portor", dessus="portor", bouts=False, pas=2.4)
            if public:
                for i in range(0, n + 1, 2):
                    u = min(max(i * w, 0.2), l - 0.2)
                    k.tube([(u, -0.02, 0.20), (u, -0.12, 0.20)], 0.011, 6)
                k.tube([(0.1, -0.12, 0.20), (l - 0.1, -0.12, 0.20)], 0.020, 8)
    flanc(12.0, 42.4, 24.0, -90, True)
    flanc(11.3, 43.2, 12.7, 90, False)
    flanc(3.0, 42.4, 12.0, 0, True)
    flanc(2.2, 45.4, 12.7, 180, False)
    flanc(0.8, 43.2, 24.0, 180, True)
    # Le bout, contre le mur : nul ne le voit, mais une balle s'y arrête.
    k.face((45.395, 12.0, 0), Y, Z, 0.7, h, "noyer", (0.2, 0.1))
    k.face((42.35, 11.95, h), X, Y, 0.90, 12.10, "portor", (0.1, 0.3), pas=1.6)
    k.face((43.25, 11.95, h), X, Y, 2.15, 0.80, "portor", (0.6, 0.3), pas=1.6)
    k.face((42.62, 24.0, h + 0.002), -Y, X, 11.2, 0.03, "moulures", bande="poli", pas=2.4)


def sofa(x0, y0, x1, y1):
    """Banquette capitonnée, dossier à l'ouest : assise à bourrelet, accoudoirs roulés, pieds de laiton."""
    k = K.k
    with k.pose(x0, y1, 0, -90):
        l, p = y1 - y0, x1 - x0
        for u in (0.10, l / 2, l - 0.10):
            for v in (0.08, p - 0.08):
                with k.pose(u, v):
                    k.tour([(0.018, 0), (0.030, 0.07), (0.030, 0.09)], 8, bande="poli")
        k.pave(0.02, 0.02, 0.09, l - 0.02, p - 0.02, 0.24, sans="z- z+", pas=1.2)
    r = lambda n, y, z, f: n
    # Le corps : un profil (profondeur, hauteur) tiré le long de la banquette ; x va du dossier au bord.
    c = [(0.88, 0.22), (0.90, 0.30), (0.89, 0.39), (0.84, 0.43), (0.70, 0.445), (0.45, 0.435), (0.30, 0.425), (0.27, 0.47), (0.24, 0.62), (0.20, 0.74), (0.14, 0.795), (0.06, 0.79), (0.01, 0.74), (0.0, 0.60), (0.0, 0.22)]
    c = np.array(c)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    m = max(2, round((y1 - y0 - 0.3) / 0.225))
    ys = np.linspace(y0 + 0.15, y1 - 0.15, 7)
    P = np.array([[(x0 + a * (x1 - x0) / 0.9, y, z) for y in ys] for a, z in c])
    U = np.array([[(m * 0.225 * (y - ys[0]) / (ys[-1] - ys[0]), q * 0.9) for y in ys] for q in s])
    k.nappe(P, U, "velours", double=True, teinte=(1.0, 0.9, 0.9))
    for y, d in ((y0, 1), (y1, -1)):
        # Accoudoir : un cylindre couché sur un flanc plein.
        a = np.linspace(0, math.tau, 11)
        cy = y + d * 0.085
        P = np.array([[(x0 + u, cy + 0.085 * math.cos(q), 0.53 + 0.085 * math.sin(q)) for u in (0.02, 0.45, 0.88)] for q in a])
        k.nappe(P, np.array([[(u, 0.1 * q) for u in (0, 0.45, 0.9)] for q in a]), "velours", double=True)
        for x, s_ in ((x0 + 0.88, 1), (x0 + 0.02, -1)):
            with k.pose(x, cy, 0.53, 90 * s_, (90, 0)):
                k.tour([(0.080, 0), (0.030, 0.012), (0, 0.014)], 10, bande="poli")
        k.pave(x0 + 0.03, min(y, y + d * 0.15), 0.22, x0 + 0.87, max(y, y + d * 0.15), 0.50, "velours", sans="z-")


def cloison(x0, y0, x1, y1, h=2.2):
    """Les écrans de la mezzanine : boiserie, soie entre deux pilastres, une frise dorée en tête."""
    k = K.k
    l, e = x1 - x0, (y1 - y0) / 2
    with k.pose((x0 + x1) / 2, (y0 + y1) / 2):
        a = l / 2
        k.pave(-a - 0.01, -e - 0.01, 0, a + 0.01, e + 0.01, 0.12, "portor", sans="z-", pas=2.2)
        for s in (0, 180):
            with k.pose(rot=s):
                K.soubassement(-a, a, 0.12, 0.92, e, 1.1)
                k.baguette(-a, a, 0.92, 0.98, 0.020, y=-e, bande="perles", bouts=False)
                n, w = K.travees(l, 1.45)
                for i in range(n):
                    u, v = -a + i * w + 0.07, -a + (i + 1) * w - 0.07
                    k.face((u, -e - 0.004, 0.98), X, Z, v - u, 0.98, "damas", (u, 0.98), pas=1.0)
                    with k.avec(detail=True):
                        for z in (1.04, 1.88):
                            k.baguette(u + 0.04, v - 0.04, z, z + 0.025, 0.014, y=-e - 0.004, bande="poli", bouts=False)
                for i in range(n + 1):
                    u = min(max(-a + i * w, -a + 0.07), a - 0.07)
                    k.baguette(u - 0.07, u + 0.07, 0.12, 1.96, 0.022, y=-e)
                    k.baguette(u - 0.014, u + 0.014, 0.18, 1.90, 0.029, y=-e, bande="poli", bouts=False)
                k.baguette(-a, a, 1.96, 2.12, 0.026, y=-e, bande="frise")
                k.baguette(-a - 0.01, a + 0.01, 2.12, h, 0.040, y=-e)
        k.face((-a, -e - 0.03, h), X, Y, l, 2 * e + 0.06, "noyer", (0.2, 0.3), pas=2.2)
        for s in (90, -90):
            with k.pose(rot=s):
                k.face((-e, -a, 0.12), X, Z, 2 * e, h - 0.12, "noyer", (0.4, 0.2), couche=True)
                k.baguette(-0.03, 0.03, 0.18, 2.06, 0.012, y=-a, bande="poli", bouts=False)


def mezzanine():
    with K.k.pose(0, 0, 3.6):
        for c in meubles("cloison", [(4.0, 11.9, 8.4, 12.1), (4.0, 19.9, 8.4, 20.1), (37.8, 15.9, 42.2, 16.1), (37.8, 22.9, 42.2, 23.1)], ETAGE, 3.6):
            cloison(*c)
        E.comptoir(19, 3.4, 27, 4.2, 2, garni=False)
        for x in (20.0, 25.0):
            with K.k.pose(x, 30.3, 0, -90):
                sofa(0, 0, 0.9, 2.4)


def bar():
    E.pourtour(34.15, 8.15, 45.4, 27.85, {"o": [(15.7, 19.2, 1.12), (19.5, 21.0, 2.1)], "e": [(12.0, 20.4, 3.4)]}, E.mur)
    tapis(34.15, 8.15, 45.4, 27.85)
    E.plafond(34.15, 8.15, 45.4, 27.85)
    comptoir_bar()
    for s in meubles("sofa", [(36.0, 17.0, 36.9, 19.4), (36.0, 20.4, 36.9, 22.8)], BAR):
        sofa(*s)
    # La table basse du salon, tournée d'un quart.
    with K.k.pose(39.0, 19.6, 0, 90):
        K.table(0, 0, 4)


# --- Côté service -------------------------------------------------------------------------------------------
def couloir():
    E.pourtour(0.6, 28.15, 45.4, 30.85, {"s": [(0.6, 1.7, 1.12), (44.3, 45.4, 1.12)], "n": [(0.6, 1.7, 1.12), (44.3, 45.4, 1.12)], "o": [(28.15, 30.85, 1.12)], "e": [(28.15, 30.85, 1.12)]}, mur_service)
    dalles(0.6, 28.15, 45.4, 30.85, (0.42, 0.38, 0.33), 1.35)
    E.plafond(0.6, 28.15, 45.4, 30.85, riche=False, teinte=(0.55, 0.5, 0.48))
    for p in meubles("paravent", [(11.4, 28.15, 11.56, 29.7), (17.8, 29.3, 17.96, 30.85), (27.8, 28.15, 27.96, 29.7), (34.6, 29.3, 34.76, 30.85)], COULOIR):
        K.paravent(*p)


def grille(x0, x1, y, h=2.6):
    """La grille du coffre : barreaux de laiton, traverses, une palmette tous les deux mètres. On voit et on tire au travers."""
    k = K.k
    for z in (0.02, 1.0, 1.06, 2.36, h - 0.05):
        k.pave(x0, y - 0.018, z, x1, y + 0.018, z + 0.035, "moulures", bande="poli", sans="x- x+", pas=2.4)
    n = round((x1 - x0) / 0.15)
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        r = 0.020 if i in (0, n) or i % 14 == 0 else 0.009
        k.pave(x - r, y - r, 0.0, x + r, y + r, h, "moulures", bande="poli", sans="z- z+")
    with k.avec(detail=True):
        for i in range(max(1, round((x1 - x0) / 2.1))):
            for s in (0, 180):
                with k.pose(x0 + 1.05 + i * 2.1, y, 1.10, s):
                    K.eventail(0.46, 0.60, 9, 0.02)


def coffre():
    E.pourtour(17.15, 31.15, 28.85, 39.4, {"e": [(37.4, 39.0, 2.4)]}, mur_coffre)
    dalles(17.15, 31.15, 28.85, 39.4, (0.70, 0.64, 0.56))
    E.plafond(17.15, 31.15, 28.85, 39.4)
    for p in meubles("paravent", [(20.6, 33.7, 25.4, 33.86), (27.4, 33.0, 27.56, 34.9), (19.6, 37.2, 19.76, 39.4), (27.2, 36.2, 28.85, 36.36), (20.5, 36.92, 22.38, 37.08), (23.62, 36.92, 25.5, 37.08)], COFFRE):
        K.paravent(*p)
    for g, b in enumerate(meubles("bac", [(18.4, 32.6, 20.2, 33.4), (25.8, 32.6, 27.6, 33.4)], COFFRE)):
        K.bac(*b, 11 + g if g < 2 else 60 + g)
    grille(17.2, 21.4, 35.0)
    grille(23.6, 28.8, 35.0)


def reserves():
    E.pourtour(0.6, 31.15, 16.85, 39.4, {}, mur_service)
    E.pourtour(29.15, 31.15, 45.4, 39.4, {"o": [(37.4, 39.0, 2.4)]}, mur_service)
    for x0, x1 in ((0.6, 16.85), (29.15, 45.4)):
        dalles(x0, 31.15, x1, 39.4, (0.42, 0.38, 0.33), 1.35)
        E.plafond(x0, 31.15, x1, 39.4, riche=False, teinte=(0.55, 0.5, 0.48))
    for i in meubles("ilot", [(10.6, 33.2, 13.4, 34.1)], RESERVES):
        K.ilot(*i)
    for g, b in enumerate(meubles("bac", [(30.6, 32.4, 32.6, 33.1)], RESERVES)):
        K.bac(*b, 13 if g < 1 else 70 + g)
