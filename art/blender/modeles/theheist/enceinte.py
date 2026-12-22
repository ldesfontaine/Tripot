"""Enceinte sono sur pieds : caisson biseauté, haut-parleur de grave cerclé d'acier, pavillon d'aigu, poignées."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, CAOUTCHOUC, FONTE, PLASTIQUE_NOIR, VOYANT
from tripot.forme import Peinture

TAILLE = (0.50, 0.45, 1.00)
TRIANGLES = 900


def construire(m):
    caisson = Peinture(0x484D56, usure=0.45)
    grille = Peinture(0x2D3138, usure=0.25)
    cone_hp = Peinture(0x6C727C, usure=0.25, brille=0.2)
    bord_hp = Peinture(0x23262C, usure=0.15)
    cuivre = Peinture(0xCFA04E, brille=0.6, usure=0.3)

    # Quatre pieds caoutchouc (z = 0 à 0.03)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.cyl(0.036, 0.032, CAOUTCHOUC, at=(0.145 * sx, 0.185 * sy, 0.000), seg=6, b=0)

    # Caisson principal (x de -0.212 à +0.188, largeur 0.480, hauteur 0.028 à 0.992)
    m.boite(0.400, 0.480, 0.964, caisson, at=(-0.012, 0, 0.028), b=0.016, pied=True)

    # Cornières métalliques aux 8 coins (atteignent ±0.250 en Y et 1.000 en Z)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for z0 in (0.026, 0.930):
                m.boite(0.056, 0.064, 0.070, ACIER_SOMBRE, at=(-0.012 + 0.184 * sx, 0.218 * sy, z0), b=0, pied=True)

    # Façade avant renfoncée (atteint x = +0.224 -> profondeur totale 0.448)
    m.boite(0.026, 0.436, 0.896, grille, at=(0.194, 0, 0.510), b=0)
    for sy in (-1, 1):
        m.boite(0.034, 0.028, 0.916, PLASTIQUE_NOIR, at=(0.207, 0.216 * sy, 0.510), b=0)
    for z in (0.064, 0.956):
        m.boite(0.034, 0.456, 0.028, PLASTIQUE_NOIR, at=(0.207, 0, z), b=0)

    # Grand haut-parleur de grave (woofer) cerclé d'un anneau acier lisible de loin
    with m.pose(at=(0.204, 0, 0.390), rot=(0, 90, 0)):
        m.cyl(0.180, 0.014, ACIER, at=(0, 0, -0.008), seg=12, b=0)
        m.tore(0.156, 0.015, bord_hp, seg=12, rond=4)
        m.tour([(0, 0.002), (0.055, 0.010), (0.142, -0.022), (0.148, -0.022), (0, -0.024)], cone_hp, seg=12)
        m.boule(0.054, cuivre, at=(0, 0, 0.004), ech=(1, 1, 0.50), seg=8)

    # Pavillon d'aigu (tweeter) rectangulaire cerclé clair
    m.boite(0.022, 0.285, 0.155, ACIER_SOMBRE, at=(0.205, 0, 0.770), b=0.005)
    m.boite(0.018, 0.240, 0.115, bord_hp, at=(0.209, 0, 0.770), b=0)
    m.cyl(0.028, 0.020, cuivre, at=(0.202, 0, 0.770), rot=(0, 90, 0), seg=8, b=0)

    # Deux évents bass-reflex cerclés clair en bas
    for sy in (-1, 1):
        m.cyl(0.032, 0.022, ACIER_SOMBRE, at=(0.196, 0.115 * sy, 0.145), rot=(0, 90, 0), seg=8, b=0)

    # Plaque acier et voyant LED vert
    m.boite(0.012, 0.095, 0.026, ACIER, at=(0.212, 0, 0.905), b=0)
    m.boite(0.014, 0.018, 0.018, VOYANT, at=(0.213, 0.165, 0.905), b=0)

    # Poignées latérales encastrées
    for sy in (-1, 1):
        m.boite(0.145, 0.020, 0.115, FONTE, at=(-0.012, 0.236 * sy, 0.540), b=0)
        m.boite(0.105, 0.018, 0.024, ACIER, at=(-0.012, 0.241 * sy, 0.540), b=0)

    # Dos technique : plaque ampli et ailettes (atteint x = -0.225)
    m.boite(0.014, 0.260, 0.300, FONTE, at=(-0.214, 0, 0.340), b=0)
    for k in range(4):
        m.boite(0.012, 0.014, 0.210, ACIER, at=(-0.219, -0.060 + k * 0.040, 0.355), b=0)
