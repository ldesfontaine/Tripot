"""Maison à véranda : toit de tôle rouge à quatre pans, poteaux blancs, fenêtres éclairées."""

from tripot.forme import Peinture

HAUTEUR, RAYON = (0.33, 0.35), 0.34
TRIANGLES = 1000
OMBRE = 0.10


def pans(m, x, y, z, a, b, c, d, h, p):
    """Toit à quatre pans : de a × b à la base jusqu'au faîte c × d, hauteur h."""
    m.boite(a, b, h, p, at=(x, y, z), b=0, pied=True, haut=(c / a, d / b))


def construire(m):
    mur, bois, blanc = Peinture(0xF6E8CC, usure=0), Peinture(0x7A4A33, usure=0.25), Peinture(0xFFF8EC, usure=0)
    tole, rive = Peinture(0xC24A35, usure=0, bas=0x9E3527), Peinture(0x8A2E22, usure=0.2)
    lueur = Peinture(0xFFD28A, lueur=1.1, usure=0)
    m.boite(0.36, 0.46, 0.028, bois, b=0.004, pied=True)
    m.boite(0.24, 0.36, 0.165, mur, at=(-0.045, 0, 0.026), b=0, pied=True)
    # Auvent de la véranda, puis le toit principal et ses côtes de tôle.
    pans(m, 0.005, 0, 0.178, 0.40, 0.50, 0.27, 0.40, 0.040, tole)
    m.boite(0.404, 0.504, 0.010, rive, at=(0.005, 0, 0.176), b=0)
    pans(m, -0.040, 0, 0.214, 0.29, 0.41, 0.012, 0.150, 0.118, tole)
    m.boite(0.022, 0.160, 0.010, rive, at=(-0.040, 0, 0.332), b=0)
    for i in range(5):
        y = -0.060 + i * 0.030
        m.tube([(0.103, y * 1.75, 0.217), (-0.032, y, 0.331)], 0.0035, rive, pas=1, rond=3)
    # Poteaux et garde-corps, avec un passage au milieu.
    for y in (-0.215, -0.075, 0.075, 0.215):
        m.boite(0.013, 0.013, 0.150, blanc, at=(0.165, y, 0.026), b=0, pied=True)
    for s in (1, -1):
        m.boite(0.008, 0.140, 0.008, blanc, at=(0.165, 0.145 * s, 0.080), b=0)
        for k in range(4):
            m.boite(0.005, 0.006, 0.050, blanc, at=(0.165, (0.100 + 0.030 * k) * s, 0.052), b=0)
        # Fenêtre éclairée, volets bleus.
        m.boite(0.008, 0.058, 0.066, lueur, at=(0.077, 0.108 * s, 0.112), b=0)
        m.boite(0.011, 0.058, 0.006, blanc, at=(0.078, 0.108 * s, 0.112), b=0)
        m.boite(0.011, 0.006, 0.066, blanc, at=(0.078, 0.108 * s, 0.112), b=0)
        for t in (1, -1):
            m.boite(0.010, 0.022, 0.070, Peinture(0x4D7FA8, usure=0.2), at=(0.078, (0.108 + 0.042 * t) * s, 0.112), b=0)
        m.boite(0.052, 0.008, 0.060, lueur, at=(-0.055, 0.182 * s, 0.112), b=0)
    # Au dos : deux fenêtres, une porte de cuisine, la citerne.
    for y in (-0.105, 0.030):
        m.boite(0.008, 0.052, 0.054, lueur, at=(-0.166, y, 0.112), b=0)
        m.boite(0.011, 0.006, 0.054, blanc, at=(-0.167, y, 0.112), b=0)
        m.boite(0.011, 0.062, 0.006, blanc, at=(-0.167, y, 0.082), b=0)
    m.boite(0.010, 0.048, 0.106, Peinture(0x5C7F5A, usure=0.2), at=(-0.166, 0.120, 0.026), b=0, pied=True)
    m.cyl(0.026, 0.080, Peinture(0x8FA3A8, usure=0.3), at=(-0.120, -0.206, 0.026), seg=10, b=0.004)
    m.boite(0.010, 0.060, 0.112, Peinture(0x5C7F5A, usure=0.2), at=(0.077, 0, 0.026), b=0, pied=True)
    m.boite(0.007, 0.030, 0.030, lueur, at=(0.081, 0, 0.108), b=0)
    m.boite(0.050, 0.100, 0.014, bois, at=(0.200, 0, 0), b=0, pied=True)
    m.boite(0.048, 0.044, 0.070, Peinture(0xA3634A, usure=0.2), at=(-0.105, -0.090, 0.262), b=0, pied=True)
