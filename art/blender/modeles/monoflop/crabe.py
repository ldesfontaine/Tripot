"""Crabe de cocotier, agrippé à sa noix, pinces levées."""

from tripot.forme import Peinture
from tripot.plateau import IVOIRE, JOUEUR, NOIR, OMBRE, pion

HAUTEUR, RAYON = (0.53, 0.64), 0.27
TRIANGLES = {"": 5000, "_bas": 1300}
COCO = Peinture(0x8A5A38, usure=0, bas=0x5A3826)


def figure(m):
    m.boule(0.098, COCO, at=(0, 0, 0.138), ech=(1.0, 1.06, 0.95), seg=18)
    # Carapace, rostre, abdomen enroulé derrière.
    m.argile([
        ("e", (0.030, 0, 0.268), (0.098, 0.090, 0.066), (0, 12, 0)),
        ("e", (0.088, 0, 0.262), (0.055, 0.058, 0.044), (0, 14, 0)),
        ("e", (-0.055, 0, 0.268), (0.070, 0.092, 0.060)),
    ], JOUEUR, k=0.025, triangles=760)
    for i, (x, z, r) in enumerate(((-0.105, 0.262, 0.086), (-0.142, 0.222, 0.078), (-0.156, 0.172, 0.064), (-0.146, 0.128, 0.046))):
        m.boule(r, OMBRE if i % 2 == 0 else JOUEUR, at=(x, 0, z), rot=(0, -35 - 28 * i, 0), ech=(0.52, 1.0, 0.66), seg=14)
    for s in (1, -1):
        # Grande pince : bras coudé, main bombée, deux doigts ivoire.
        k = 1.0 if s > 0 else 0.86
        m.tube([(0.070, 0.070 * s, 0.262), (0.098, 0.152 * s, 0.292), (0.112, 0.158 * s, 0.375)], lambda t: 0.033 - 0.010 * t, JOUEUR, pas=6, rond=9 if m.fin else 6)
        m.boule(0.050 * k, JOUEUR, at=(0.118, 0.160 * s, 0.436), rot=(-8 * s, 8, 0), ech=(0.92, 1.08, 1.50), seg=16)
        m.tube([(0.120, 0.184 * s, 0.480), (0.130, 0.188 * s, 0.548 * (0.5 + k / 2)), (0.140, 0.146 * s, 0.592 * (0.5 + k / 2))], lambda t: 0.027 * k * (1 - t) + 0.004, IVOIRE, pas=6, rond=8)
        m.tube([(0.124, 0.134 * s, 0.482), (0.134, 0.116 * s, 0.528), (0.142, 0.124 * s, 0.566 * (0.5 + k / 2))], lambda t: 0.018 * k * (1 - t) + 0.003, IVOIRE, pas=5, rond=7)
        # Pattes : trois paires, de la carapace au socle, qui embrassent la noix.
        for i, (x, dx) in enumerate(((0.050, 0.070), (0.005, 0.010), (-0.040, -0.060))):
            m.tube([(x, 0.074 * s, 0.255), (x + dx * 0.6, 0.176 * s, 0.262 - 0.006 * i), (x + dx * 1.15, 0.196 * s, 0.150), (x + dx * 1.3, 0.158 * s, 0.056)], lambda t: 0.0215 * (1 - t) + 0.0065, OMBRE if i % 2 == 0 else JOUEUR, pas=6 if m.fin else 3, rond=6)
        # Yeux au bout de leur tige, antennes.
        m.tube([(0.118, 0.026 * s, 0.285), (0.140, 0.034 * s, 0.336)], 0.0085, JOUEUR, pas=1, rond=7)
        m.boule(0.0185, NOIR, at=(0.143, 0.035 * s, 0.350), seg=12)
        if m.fin:
            m.boule(0.006, IVOIRE, at=(0.156, 0.041 * s, 0.360), seg=6)
            m.tube([(0.130, 0.014 * s, 0.268), (0.190, 0.040 * s, 0.318), (0.215, 0.085 * s, 0.300)], lambda t: 0.0050 - 0.003 * t, OMBRE, pas=7, rond=5)
    # Sillons de la carapace.
    if m.fin:
        for x in (-0.030, 0.012):
            m.tube([(x + 0.022, 0.082, 0.292), (x, 0.045, 0.325), (x - 0.006, 0, 0.334), (x, -0.045, 0.325), (x + 0.022, -0.082, 0.292)], 0.0065, OMBRE, pas=10, rond=5)


def noeuds():
    return pion("crabe", figure)
