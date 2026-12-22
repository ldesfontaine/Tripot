"""Caisse-enregistreuse sur comptoir : deux nœuds, `plein` (tiroir fermé, voyant allumé) et `vide` (tiroir ouvert, vide)."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, BLANC, BOIS, BOIS_SOMBRE, CREME, ECRAN, FONTE, LAITON, VERT, VOYANT
from tripot.forme import Modele, Peinture

TAILLE = (1.20, 0.60, 1.15)
TRIANGLES = 1800


def comptoir(m):
    noyer = BOIS_SOMBRE
    clair = BOIS
    # Plinthe sombre (z = 0 à 0.08)
    m.boite(0.540, 1.140, 0.080, FONTE, at=(0, 0, 0.000), b=0, pied=True)
    # Corps du comptoir (z = 0.075 à 0.790)
    m.boite(0.540, 1.160, 0.715, noyer, at=(0, 0, 0.075), b=0.010, pied=True)
    # Façade avant (+X) à trois panneaux moulurés (relief franc >= 1 cm)
    for k in (-1, 0, 1):
        m.boite(0.024, 0.315, 0.540, clair, at=(0.272, k * 0.355, 0.430), b=0.005)
        m.boite(0.018, 0.245, 0.470, noyer, at=(0.286, k * 0.355, 0.430), b=0)
    # Tablette porte-sac côté client (+X)
    m.boite(0.065, 1.060, 0.024, clair, at=(0.268, 0, 0.640), b=0.005)
    # Niches côté caissier (-X, en relief propre)
    for y in (-0.28, 0.28):
        m.boite(0.022, 0.460, 0.260, Peinture(0x452B19, usure=0.2), at=(-0.272, y, 0.280), b=0)
        m.boite(0.022, 0.460, 0.260, Peinture(0x452B19, usure=0.2), at=(-0.272, y, 0.590), b=0)
    # Plateau de comptoir (atteint exactement 1.20 × 0.60, dessus à z = 0.836)
    m.boite(0.600, 1.200, 0.048, clair, at=(0, 0, 0.788), b=0.010, pied=True)
    # Coupelle à monnaie côté gauche (+Y)
    m.cyl(0.088, 0.022, LAITON, at=(0.060, 0.360, 0.836), seg=10, b=0.005)


def machine_caisse(m, plein):
    corps = Peinture(0x3B4046, usure=0.35, brille=0.25)
    touche = CREME
    billet = VERT
    ecran = ECRAN if plein else Peinture(0x20262A, usure=0.1)
    led = VOYANT if plein else Peinture(0x363A3E, usure=0.1)

    with m.pose(at=(-0.055, -0.100, 0.836)):
        m.boite(0.360, 0.440, 0.092, FONTE, at=(0, 0, 0.000), b=0.008, pied=True)
        if plein:
            m.boite(0.028, 0.400, 0.072, ACIER_SOMBRE, at=(0.184, 0, 0.046), b=0.004)
            m.cyl(0.012, 0.016, LAITON, at=(0.194, 0, 0.046), rot=(0, 90, 0), seg=6, b=0)
        else:
            m.boite(0.240, 0.396, 0.018, FONTE, at=(0.220, 0, 0.010), b=0, pied=True)
            for sy in (-1, 1):
                m.boite(0.240, 0.016, 0.066, FONTE, at=(0.220, 0.190 * sy, 0.010), b=0, pied=True)
            m.boite(0.022, 0.400, 0.072, ACIER_SOMBRE, at=(0.338, 0, 0.046), b=0.004)
            for y_c in (-0.095, 0.0, 0.095):
                m.boite(0.215, 0.010, 0.048, ACIER_SOMBRE, at=(0.220, y_c, 0.018), b=0, pied=True)
            m.cyl(0.012, 0.016, LAITON, at=(0.346, 0, 0.046), rot=(0, 90, 0), seg=6, b=0)

        # Bloc clavier incliné
        m.boite(0.320, 0.410, 0.145, corps, at=(-0.015, 0, 0.090), b=0.014, haut=(0.72, 0.94), pied=True)
        with m.pose(at=(0.065, -0.020, 0.175), rot=(0, 26, 0)):
            m.boite(0.140, 0.250, 0.018, FONTE, at=(0, 0, 0), b=0)
            for r in range(3):
                for c in range(4):
                    m.boite(0.024, 0.036, 0.016, touche if (r + c) % 3 else LAITON, at=(-0.042 + r * 0.042, -0.084 + c * 0.056, 0.012), b=0)

        # Rouleau ticket papier
        m.boite(0.110, 0.088, 0.075, ACIER_SOMBRE, at=(-0.020, 0.155, 0.220), b=0.006, pied=True)
        m.boite(0.010, 0.056, 0.060, BLANC, at=(0.022, 0.155, 0.295), rot=(0, 18 if plein else -38, 0), b=0)

        # Tourelle d'affichage client (haut exact = 1.150)
        m.cyl(0.022, 0.075, ACIER, at=(-0.095, -0.040, 0.215), seg=8, b=0)
        m.boite(0.066, 0.220, 0.084, corps, at=(-0.095, -0.040, 0.272), b=0.008)
        m.boite(0.014, 0.184, 0.052, ecran, at=(-0.062, -0.040, 0.272), b=0)
        m.boite(0.014, 0.184, 0.052, ecran, at=(-0.128, -0.040, 0.272), b=0)
        m.boite(0.016, 0.018, 0.018, led, at=(-0.060, 0.082, 0.295), b=0)

    if plein:
        for k in range(3):
            m.boite(0.078, 0.145, 0.016, billet, at=(0.02 + k * 0.008, 0.360, 0.862 + k * 0.015), rot=(0, 0, -8 + k * 11), b=0)
        m.boite(0.080, 0.028, 0.046, LAITON, at=(0.028, 0.360, 0.880), b=0)
        for y_p in (0.19, 0.23):
            m.cyl(0.014, 0.020, LAITON, at=(0.145, y_p, 0.836), seg=6, b=0)


def noeuds():
    p = Modele(ombre=0.45)
    comptoir(p)
    machine_caisse(p, plein=True)

    v = Modele(ombre=0.45)
    comptoir(v)
    machine_caisse(v, plein=False)
    return {"plein": p, "vide": v}
