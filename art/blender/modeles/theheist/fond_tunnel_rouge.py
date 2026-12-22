"""Métro : bouche de tunnel est, signal rouge."""

from tripot.lieux import tunnel

TRIANGLES = 700


def construire(m):
    tunnel(m, "rouge")
