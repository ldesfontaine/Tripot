"""Hôtel : tour arrondie, balcons à chaque étage, rez-de-chaussée vitré, toit-terrasse."""

import math

from tripot.forme import Peinture, superellipse

HAUTEUR, RAYON = (0.68, 0.70), 0.35
TRIANGLES = 1800
OMBRE = 0.09


def construire(m):
    mur, dalle = Peinture(0xF4E7D2, usure=0), Peinture(0xFFFAF0, usure=0)
    verre, lueur = Peinture(0x4F7C96, brille=1, usure=0), Peinture(0xFFD28A, lueur=1.0, usure=0)
    corail, laiton = Peinture(0xCB5B3E, usure=0.2), Peinture(0xD2A256, brille=0.8, usure=0.2)
    ovale = lambda a, b, n=14: superellipse(a, b, 3.4, n)

    def anneau(a, b, z, h, p, n=14):
        m.plaque(ovale(a, b, n), h, p, at=(0, 0, z), b=0)

    anneau(0.205, 0.262, 0.0, 0.020, Peinture(0xCDBBA0, usure=0), 18)
    # Hall vitré, en retrait sous la tour, marquise et tapis.
    anneau(0.112, 0.182, 0.020, 0.074, lueur)
    for i in range(7):
        y = -0.150 + i * 0.050
        m.boite(0.012, 0.010, 0.074, corail, at=(0.113 - 0.10 * (y / 0.19) ** 4, y, 0.020), b=0, pied=True)
    m.boite(0.105, 0.150, 0.014, corail, at=(0.150, 0, 0.082), b=0.003, pied=True)
    for y in (-0.064, 0.064):
        m.boite(0.008, 0.008, 0.064, laiton, at=(0.192, y, 0.020), b=0, pied=True)
    m.boite(0.090, 0.060, 0.004, Peinture(0xA83A32, usure=0), at=(0.158, 0, 0.020), b=0, pied=True)
    anneau(0.146, 0.214, 0.094, 0.018, dalle)
    # Six étages : baie en retrait, dalle, garde-corps, refends qui font les loggias.
    pas = 0.078
    for k in range(6):
        z = 0.112 + k * pas
        r = 1 - 0.022 * k
        a, b = 0.108 * r, 0.178 * r
        anneau(a, b, z, pas - 0.014, verre)
        anneau(a + 0.030, b + 0.026, z + pas - 0.016, 0.016, dalle)
        for i in range(5):
            y = (i - 2) * 0.066 * r
            m.boite(0.036, 0.009, pas - 0.014, mur, at=(a + 0.004, y, z), b=0, pied=True)
            # Quelques chambres allumées, jamais les mêmes.
            if i < 4 and (i * 5 + k * 3) % 7 in (0, 2, 5):
                m.boite(0.006, 0.050 * r, pas - 0.026, lueur, at=(a + 0.0015, y + 0.033 * r, z + 0.004), b=0, pied=True)
        m.boite(0.005, 0.262 * r, 0.018, corail if k % 2 == 0 else dalle, at=(a + 0.028, 0, z), b=0, pied=True)
    # Au dos, l'escalier de secours et quelques fenêtres.
    m.boite(0.030, 0.056, 0.500, mur, at=(-0.118, 0.045, 0.094), b=0, pied=True)
    for k in range(4):
        m.boite(0.006, 0.030, 0.040, lueur, at=(-0.1335, 0.045, 0.124 + k * pas), b=0, pied=True)
    # Couronne : attique, pergola, enseigne en forme de soleil.
    z = 0.112 + 6 * pas
    anneau(0.070, 0.112, z, 0.050, mur)
    m.boite(0.006, 0.150, 0.030, lueur, at=(0.070, 0, z + 0.010), b=0, pied=True)
    anneau(0.088, 0.132, z + 0.050, 0.012, corail)
    m.cyl(0.026, 0.010, laiton, at=(0.010, 0, z + 0.076), rot=(0, 90, 0), seg=12, b=0)
    for i in range(5):
        a = math.radians(-70 + 35 * i)
        m.boite(0.006, 0.006, 0.016, laiton, at=(0.015, 0.0345 * math.sin(a), z + 0.076 + 0.0345 * math.cos(a)), rot=(-math.degrees(a), 0, 0), b=0)
    m.boite(0.008, 0.008, 0.030, laiton, at=(0.012, 0, z + 0.050), b=0, pied=True)
