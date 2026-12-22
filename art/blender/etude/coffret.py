"""Objet vedette de l'étude : coffret à jetons d'une salle privée. Noyer, laiton, cuir, velours, jetons de porcelaine. Posé, avant vers +x."""
import math

from tripot.forme import Peinture as P

NOYER, FONCE = P(0x6E4629, usure=0.25), P(0x4A2E20, usure=0.25)
LAITON, ACIER = P(0xC79A4B, usure=0.3), P(0xB4B8BE, usure=0.3)
CUIR, VELOURS = P(0x4E1B20, usure=0.1), P(0x1F4B3E, usure=0)
JETONS = [P(0xB3262A, usure=0), P(0x243B52, usure=0), P(0xE8DCC2, usure=0), P(0x2A6B4A, usure=0), P(0x26211F, usure=0)]
IVOIRE = P(0xEFE4CC, usure=0)
L, W, H, E = 0.27, 0.40, 0.115, 0.014  # profondeur, largeur, hauteur, épaisseur des planches


def vis(m, at, rot, r=0.0034):
    """Tête de vis fraisée, sa fente tournée au hasard de sa place."""
    a = (at[0] * 7919 + at[1] * 104729 + at[2] * 1299709) % 180
    with m.pose(at, rot):
        m.tour([(0, 0), (r, 0), (r * 0.92, 0.0008), (r * 0.5, 0.0013), (0, 0.0014)], LAITON, seg=14, lisse=50)
        m.boite(r * 1.7, r * 0.26, 0.0004, FONCE, at=(0, 0, 0.00135), rot=(0, 0, a), b=0)


def coin(m, sx, sy):
    """Équerre de laiton sur trois faces, une vis par aile."""
    x, y = sx * L / 2, sy * W / 2
    e, c = 0.0014, 0.030
    for z0, dz in ((0.008, 0.032), (H - 0.036, 0.034)):
        m.boite(e, c, dz, LAITON, at=(x + sx * e / 2, y - sy * (c / 2 - e), z0 + dz / 2), b=0.0005, seg=2)
        m.boite(c, e, dz, LAITON, at=(x - sx * (c / 2 - e), y + sy * e / 2, z0 + dz / 2), b=0.0005, seg=2)
        vis(m, (x + sx * e, y - sy * c * 0.62, z0 + dz / 2), (0, 90 * sx, 0))
        vis(m, (x - sx * c * 0.62, y + sy * e, z0 + dz / 2), (-90 * sy, 0, 0))


def coffret(m, fin):
    s2 = 2 if fin else 1
    # Pieds tournés, fond, quatre planches, assemblage apparent aux angles.
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.tour([(0, 0), (0.010, 0, 0.002), (0.013, 0.006, 0.002), (0.010, 0.012), (0, 0.012)], LAITON, at=(sx * (L / 2 - 0.022), sy * (W / 2 - 0.022), 0), seg=18)
    with m.pose((0, 0, 0.012)):
        m.boite(L - 2 * E, W - 2 * E, 0.010, FONCE, at=(0, 0, 0.005), b=0)
        for s in (-1, 1):
            m.boite(E, W, H, NOYER, at=(s * (L - E) / 2, 0, H / 2), b=0.0022, seg=s2)
            m.boite(L - 2 * E, E, H, NOYER, at=(0, s * (W - E) / 2, H / 2), b=0.0015, seg=1)
        # Filet de laiton marqueté, dans l'épaisseur du haut.
        for s in (-1, 1):
            m.boite(0.0022, W - 0.012, 0.0012, LAITON, at=(s * (L - E) / 2, 0, H + 0.0002), b=0)
            m.boite(L - 0.012, 0.0022, 0.0012, LAITON, at=(0, s * (W - E) / 2, H + 0.0002), b=0)
        if fin:
            for sx in (-1, 1):
                for sy in (-1, 1):
                    coin(m, sx, sy)
        # Plateau gainé de velours, cinq gouttières de jetons couchés.
        m.boite(L - 2 * E, W - 2 * E, 0.030, VELOURS, at=(0, 0, 0.030), b=0.002)
        for k in range(5):
            y = (k - 2) * 0.0665
            teinte = JETONS[k]
            if fin:
                n = 26 - (3 * k * k) % 9
                for i in range(n):
                    x = -0.108 + i * 0.0037
                    penche = 3.0 if i == n - 1 else 0.0
                    m.tour([(0, 0), (0.0205, 0), (0.0212, 0.0008), (0.0212, 0.0027), (0.0205, 0.0035), (0, 0.0035)], teinte if i % 9 else IVOIRE, at=(x, y, 0.0555), rot=(0, 90 + penche, 0), seg=22, lisse=50)
            else:
                m.cyl(0.021, 0.088, teinte, at=(-0.108, y, 0.0555), rot=(0, 90, 0), seg=12, b=0)
        # Poignées de côté : deux platines, une anse qui pend.
        for s in (-1, 1):
            for dx in (-0.034, 0.034):
                m.tour([(0, 0), (0.0095, 0, 0.0008), (0.0085, 0.0022), (0.005, 0.003), (0.0045, 0.008), (0, 0.009)], LAITON, at=(dx, s * W / 2, 0.066), rot=(-90 * s, 0, 0), seg=18)
            m.tube([(-0.034, s * (W / 2 + 0.007), 0.066), (-0.033, s * (W / 2 + 0.010), 0.046), (-0.018, s * (W / 2 + 0.012), 0.036), (0.018, s * (W / 2 + 0.012), 0.036), (0.033, s * (W / 2 + 0.010), 0.046), (0.034, s * (W / 2 + 0.007), 0.066)], lambda t: 0.0034 + 0.0012 * math.sin(math.pi * t), LAITON, pas=20, rond=10)
        # Serrure à combinaison, au milieu de la façade.
        with m.pose((L / 2, 0, 0.058), (0, 90, 0)):
            m.tour([(0, 0), (0.036, 0, 0.001), (0.036, 0.0025, 0.001), (0.0335, 0.0035), (0, 0.0035)], LAITON, seg=48)
            m.tour([(0, 0.0035), (0.0255, 0.0035), (0.0255, 0.0085, 0.0012), (0.0235, 0.0098), (0.0150, 0.0104), (0, 0.0104)], ACIER, seg=48)
            m.tour([(0, 0.0104), (0.0125, 0.0104), (0.0120, 0.0190, 0.0012), (0.0100, 0.0205), (0, 0.0205)], LAITON, seg=24)
            if fin:
                for i in range(24):
                    a = math.tau * i / 24
                    m.boite(0.0010, 0.0012, 0.0078, LAITON, at=(0.0125 * math.cos(a), 0.0125 * math.sin(a), 0.0148), rot=(0, 0, math.degrees(a)), b=0)
                for i in range(6):
                    a = math.tau * (i + 0.5) / 6
                    vis(m, (0.0305 * math.cos(a), 0.0305 * math.sin(a), 0.0035), (0, 0, 0), 0.0024)
            m.boite(0.0045, 0.0014, 0.0016, FONCE, at=(-0.0295, 0, 0.0040), b=0)
        # Plaque à graver.
        m.boite(0.0016, 0.105, 0.020, LAITON, at=(L / 2 + 0.0007, 0.118, 0.070), b=0.0006, seg=s2)
        for dy in (-0.0475, 0.0475):
            vis(m, (L / 2 + 0.0015, 0.118 + dy, 0.070), (0, 90, 0), 0.0022)
        # Couvercle ouvert, un peu au-delà de la verticale, retenu par deux compas.
        with m.pose((-L / 2 + 0.004, 0, H + 0.004), (0, -108, 0)):
            with m.pose((L / 2, 0, 0)):
                m.boite(L, W, 0.012, NOYER, at=(0, 0, 0.022), b=0.0025, seg=s2)
                for s in (-1, 1):
                    m.boite(E, W, 0.026, NOYER, at=(s * (L - E) / 2, 0, 0.008), b=0.0018, seg=s2)
                    m.boite(L - 2 * E, E, 0.026, NOYER, at=(0, s * (W - E) / 2, 0.008), b=0.0015)
                # Capitonnage de cuir : coussins bombés, clous de laiton aux croisées.
                nx, ny = (3, 5) if fin else (1, 1)
                px, py = (L - 2 * E - 0.006) / nx, (W - 2 * E - 0.006) / ny
                for i in range(nx):
                    for j in range(ny):
                        m.boite(px - 0.0015, py - 0.0015, 0.012, CUIR, at=((i - (nx - 1) / 2) * px, (j - (ny - 1) / 2) * py, 0.011), rot=(180, 0, 0), b=0.0035, seg=s2, bombe=0.0035)
                if fin:
                    for i in range(nx - 1):
                        for j in range(ny - 1):
                            m.boule(0.0042, LAITON, at=((i - (nx - 2) / 2) * px, (j - (ny - 2) / 2) * py, 0.0065), seg=12, ech=(1, 1, 0.7))
        for sy in (-1, 1):
            m.cyl(0.0042, 0.050, LAITON, at=(-L / 2 - 0.002, sy * 0.11 - 0.025, H + 0.002), rot=(-90, 0, 0), seg=12, b=0.0008)
            m.tube([(0.030, sy * (W / 2 - E - 0.004), H - 0.012), (-0.050, sy * (W / 2 - E - 0.004), H + 0.052), (-0.150, sy * (W / 2 - E - 0.004), H + 0.095)], 0.0022, LAITON, pas=6, rond=6)
