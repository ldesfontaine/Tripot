"""Vitrine de bijouterie sur meuble : deux nœuds, `plein` (bijoux éclairés) et `vide` (dévalisée)."""

from tripot.couleurs import AMPOULE, BOIS_SOMBRE, CREME, FONTE, LAITON
from tripot.forme import Modele, Peinture

TAILLE = (1.20, 0.60, 1.10)
TRIANGLES = 1800


def base(m, eclaire):
    noyer = BOIS_SOMBRE
    velours = Peinture(0x6E1E28, usure=0.1)
    velours_clair = Peinture(0x882934, usure=0.1)
    laiton = LAITON
    bandeau = AMPOULE if eclaire else Peinture(0x6A6458, usure=0.15)

    m.boite(0.540, 1.140, 0.080, FONTE, at=(0, 0, 0.000), b=0, pied=True)
    m.boite(0.580, 1.180, 0.565, noyer, at=(0, 0, 0.075), b=0.010, pied=True)
    for sx in (-1, 1):
        for y in (-0.285, 0.285):
            m.boite(0.018, 0.480, 0.410, Peinture(0x573620, usure=0.35), at=(0.288 * sx, y, 0.355), b=0.005)
            m.boite(0.012, 0.420, 0.350, noyer, at=(0.294 * sx, y, 0.355), b=0)
            if sx < 0:
                m.boite(0.016, 0.095, 0.018, laiton, at=(-0.298, y, 0.475), b=0)
    m.boite(0.600, 1.200, 0.044, noyer, at=(0, 0, 0.638), b=0.010, pied=True)
    m.boite(0.540, 1.130, 0.022, velours, at=(0, 0, 0.680), b=0, pied=True)

    # Cadre supérieur ouvert en laiton
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.boite(0.026, 0.026, 0.415, laiton, at=(0.278 * sx, 0.578 * sy, 0.680), b=0, pied=True)
    for sx in (-1, 1):
        m.boite(0.030, 1.186, 0.032, laiton, at=(0.278 * sx, 0, 1.084), b=0.005)
    for sy in (-1, 1):
        m.boite(0.586, 0.030, 0.032, laiton, at=(0, 0.578 * sy, 1.084), b=0.005)
    m.boite(0.028, 1.080, 0.014, bandeau, at=(0.220, 0, 1.062), b=0)
    m.boite(0.028, 1.080, 0.014, bandeau, at=(-0.220, 0, 1.062), b=0)
    return velours_clair


def noeuds():
    or_vif = Peinture(0xE8BC52, brille=0.9, usure=0.35)
    diamant = Peinture(0xE8F4FA, brille=1.0, usure=0.1)
    rubis = Peinture(0xD43038, brille=0.85, usure=0.1)
    emeraude = Peinture(0x2EA868, brille=0.85, usure=0.1)
    saphir = Peinture(0x2E6CD4, brille=0.85, usure=0.1)

    p = Modele(ombre=0.45)
    velours_clair = base(p, eclaire=True)
    # Buste porte-collier central
    p.boite(0.180, 0.240, 0.045, velours_clair, at=(0, 0, 0.700), b=0, pied=True)
    p.boite(0.110, 0.165, 0.185, velours_clair, at=(-0.015, 0, 0.742), rot=(0, -18, 0), b=0.015, haut=(0.7, 0.55), pied=True)
    p.tore(0.056, 0.010, or_vif, at=(0.015, 0, 0.855), rot=(0, 72, 0), arc=(-110, 110), seg=10, rond=4)
    p.boule(0.022, emeraude, at=(0.048, 0, 0.800), ech=(0.7, 1.0, 1.25), seg=6)
    # Présentoir gauche (+Y) : écrin + bracelet or et rubis
    p.boite(0.240, 0.280, 0.040, CREME, at=(0, 0.340, 0.700), b=0.006, pied=True)
    p.boite(0.180, 0.220, 0.030, velours_clair, at=(0, 0.340, 0.736), b=0, pied=True)
    p.tore(0.068, 0.012, or_vif, at=(0, 0.340, 0.785), rot=(18, 0, 0), seg=10, rond=4)
    p.boule(0.020, rubis, at=(0.055, 0.340, 0.805), seg=6)
    for y_off in (-0.065, 0.065):
        p.cyl(0.018, 0.036, or_vif, at=(-0.055, 0.340 + y_off, 0.764), seg=6, b=0)
    # Présentoir droit (-Y) : trois bagues sur écrins
    p.boite(0.240, 0.280, 0.055, CREME, at=(-0.020, -0.340, 0.700), b=0.006, pied=True)
    for k, gem in enumerate((diamant, saphir, rubis)):
        y_b = -0.415 + k * 0.075
        p.boite(0.048, 0.048, 0.042, velours_clair, at=(0.010, y_b, 0.752), b=0, pied=True)
        p.tore(0.018, 0.005, or_vif, at=(0.010, y_b, 0.805), rot=(90, 0, 0), seg=8, rond=4)
        p.boule(0.014, gem, at=(0.010, y_b, 0.824), seg=6)
    for y_l in (-0.16, 0.16):
        p.boite(0.060, 0.105, 0.028, or_vif, at=(0.145, y_l, 0.700), rot=(0, 0, 12 * (1 if y_l > 0 else -1)), b=0, haut=(0.78, 0.84), pied=True)

    # Nœud VIDE : lumière éteinte, présentoirs renversés
    v = Modele(ombre=0.45)
    velours_clair = base(v, eclaire=False)
    v.boite(0.180, 0.240, 0.042, velours_clair, at=(0.02, -0.05, 0.700), rot=(0, 0, 22), b=0, pied=True)
    v.boite(0.110, 0.165, 0.185, velours_clair, at=(0.03, 0.07, 0.745), rot=(82, 12, 34), b=0.015, haut=(0.7, 0.55))
    v.boite(0.240, 0.280, 0.040, CREME, at=(-0.03, 0.365, 0.700), rot=(0, 0, -16), b=0.006, pied=True)
    v.boite(0.240, 0.280, 0.055, CREME, at=(0.02, -0.320, 0.700), rot=(0, 0, 19), b=0.006, pied=True)
    v.boite(0.048, 0.048, 0.042, velours_clair, at=(0.12, -0.22, 0.722), rot=(90, 0, 40), b=0)
    v.boite(0.048, 0.048, 0.042, velours_clair, at=(-0.10, 0.24, 0.722), rot=(0, 90, -25), b=0)

    return {"plein": p, "vide": v}
