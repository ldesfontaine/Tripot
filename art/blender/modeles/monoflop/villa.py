"""Villa : deux plateaux décalés, grandes baies, terrasse et bassin."""

from tripot.forme import Peinture

HAUTEUR, RAYON = (0.29, 0.31), 0.35
TRIANGLES = 1200
OMBRE = 0.10


def construire(m):
    mur, beton = Peinture(0xF7F1E6, usure=0.1), Peinture(0xDCD3C6, usure=0.2)
    bois, sombre = Peinture(0xA8683E, usure=0.3), Peinture(0x3A3E46, usure=0.2)
    verre, lueur = Peinture(0x6E9DB4, brille=1, usure=0), Peinture(0xFFD79A, lueur=1.0, usure=0)
    m.boite(0.42, 0.50, 0.022, Peinture(0xCDBBA0, usure=0.2), b=0.004, pied=True)
    # Rez-de-chaussée, long, tourné vers le bassin.
    m.boite(0.190, 0.340, 0.112, mur, at=(-0.085, 0.040, 0.022), b=0.003, pied=True)
    m.boite(0.250, 0.400, 0.016, beton, at=(-0.070, 0.036, 0.134), b=0.004, pied=True)
    # Étage en porte-à-faux, décalé vers la droite.
    m.boite(0.205, 0.240, 0.108, bois, at=(-0.045, -0.095, 0.150), b=0.003, pied=True)
    m.boite(0.262, 0.300, 0.016, mur, at=(-0.035, -0.095, 0.258), b=0.004, pied=True)
    m.boite(0.236, 0.274, 0.012, sombre, at=(-0.035, -0.095, 0.272), b=0, pied=True)
    m.boite(0.050, 0.060, 0.022, beton, at=(-0.085, -0.040, 0.280), b=0, pied=True)
    # Baies : montants fins devant la lumière.
    m.boite(0.006, 0.215, 0.084, lueur, at=(0.0115, 0.070, 0.070), b=0)
    for i in range(5):
        m.boite(0.010, 0.006, 0.088, sombre, at=(0.013, 0.070 + (i - 2) * 0.052, 0.070), b=0)
    m.boite(0.006, 0.190, 0.072, verre, at=(0.059, -0.095, 0.206), b=0)
    m.boite(0.005, 0.060, 0.072, lueur, at=(0.0605, -0.150, 0.206), b=0)
    for i in range(4):
        m.boite(0.010, 0.006, 0.076, sombre, at=(0.061, -0.095 + (i - 1.5) * 0.063, 0.206), b=0)
    m.boite(0.100, 0.006, 0.055, verre, at=(-0.050, -0.2165, 0.206), b=0)
    # Poteau du porte-à-faux, garde-corps vitré du toit-terrasse.
    m.boite(0.014, 0.014, 0.128, sombre, at=(0.046, -0.195, 0.022), b=0, pied=True)
    m.boite(0.004, 0.196, 0.034, verre, at=(0.050, 0.136, 0.150), b=0, pied=True)
    m.boite(0.230, 0.004, 0.034, verre, at=(-0.066, 0.232, 0.150), b=0, pied=True)
    # Terrasse de bois, bassin à margelle, deux transats, un parasol.
    for i in range(5):
        m.boite(0.026, 0.225, 0.006, bois if i % 2 else Peinture(0xB87A4C, usure=0.2), at=(0.042 + i * 0.028, 0.115, 0.022), b=0, pied=True)
    m.boite(0.128, 0.196, 0.012, mur, at=(0.128, -0.125, 0.022), b=0.003, pied=True)
    m.boite(0.104, 0.172, 0.004, Peinture(0x4FB2D6, brille=1, usure=0), at=(0.128, -0.125, 0.0335), b=0, pied=True)
    for y in (0.060, 0.110):
        m.boite(0.060, 0.026, 0.008, mur, at=(0.120, y, 0.034), b=0)
        m.boite(0.030, 0.026, 0.006, mur, at=(0.082, y, 0.045), rot=(0, 42, 0), b=0)
    m.tube([(0.135, 0.180, 0.026), (0.135, 0.180, 0.125)], 0.0035, mur, pas=1, rond=4)
    m.tour([(0.062, 0.106), (0, 0.134)], Peinture(0xE8A03A, usure=0), at=(0.135, 0.180, 0), seg=8, lisse=20, ouvert=True)
    m.tour([(0.060, 0.1055), (0, 0.1055)][::-1], Peinture(0xB87722, usure=0), at=(0.135, 0.180, 0), seg=8, ouvert=True)
    # Au dos : bandeau vitré, porte de service, claustra de bois.
    m.boite(0.005, 0.150, 0.026, verre, at=(-0.1485, -0.090, 0.225), b=0)
    m.boite(0.005, 0.110, 0.030, lueur, at=(-0.1815, 0.110, 0.100), b=0)
    m.boite(0.006, 0.044, 0.088, sombre, at=(-0.1815, -0.040, 0.022), b=0, pied=True)
    for i in range(6):
        m.boite(0.008, 0.008, 0.105, bois, at=(-0.183, -0.085 - i * 0.017, 0.022), b=0, pied=True)
    # Deux arbres en pot.
    for x, y in ((0.170, 0.225), (0.060, -0.230)):
        m.boule(0.024, Peinture(0x5E9150, usure=0, bas=0x3F6E3C), at=(x, y, 0.052), ech=(1, 1, 1.2), seg=8)
