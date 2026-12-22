"""Les matières des personnages : peau, toiles, cuirs, métaux. L'usure et la saleté se calculent sur la forme."""

import bpy

import usine as U
from corps import PACK
from usine import Matiere


def image(m, chemin, coord=None, donnee=False):
    """Une image du paquet CC0 : (couleur, transparence)."""
    img = bpy.data.images.load(str(chemin), check_existing=True)
    if donnee:
        img.colorspace_settings.name = "Non-Color"
    n = m.t.nodes.new("ShaderNodeTexImage")
    n.image = img
    m.t.links.new(coord or m.uv(), n.inputs[0])
    return n.outputs[0], n.outputs[1]


porte = lambda m, nom: m.n("Attribute", sortie=2, attribute_name=nom)


class Penderie(dict):
    """Les matières d'un personnage, par nom : les communes, et de quoi en faire d'autres."""

    def __init__(self, photo, teint=0xE0B08C, hale=0.55, iris="brownlight", gants=(0x3A2A22, 0x54402F), cheveux=(0x2C1A12, 0x7A4E31)):
        super().__init__()
        M = self
        self.rayures = U.rayures("rayures", 700)

        # Peau : la photo CC0, un peu hâlée ; mate, à peine moins sur le nez et les lèvres. Le gant de cuir est peint sur la main.
        m = Matiere("peau")
        lieu = m.lieu()
        c, _ = image(m, PACK / "skins" / photo)
        c = m.mele(hale, c, m.mele(1.0, c, teint, "MULTIPLY"))
        c = m.mele(m.fois(m.seuil(m.bruit(lieu, 90.0, 4.0), 0.35, 0.75), 0.10), c, 0xB07858)
        gant, bord = porte(m, "gant"), porte(m, "ourlet")
        cuir = m.mele(m.seuil(m.bruit(lieu, 60.0, 6.0), 0.35, 0.7), *gants)
        cuir = m.mele(m.fois(m.seuil(m.creux(0.012), 0.4, 0.9), 0.7), cuir, 0x1C1512)
        cuir = m.mele(m.fois(bord, 0.5), cuir, 0x8A6B4C)
        c = m.mele(gant, c, cuir)
        r = m.lerp(gant, m.plus(0.60, m.fois(m.bruit(lieu, 400.0, 2.0), 0.10)), m.plus(0.52, m.fois(m.bruit(lieu, 120.0, 4.0), 0.25)))
        pore = m.fois(m.bruit(lieu, 900.0, 2.0), 0.35)
        M["peau"] = m.fin(c, r, 0.0, m.bosses(m.lerp(gant, pore, m.bruit(lieu, 350.0, 5.0)), 0.35, 0.0006))

        m = Matiere("oeil")
        c, _ = image(m, PACK / f"eyes/materials/{iris}_eye.png")
        M["oeil"] = m.fin(m.mele(1.0, c, 0xD8D2CC, "MULTIPLY"), 0.30)
        for nom, f in (("sourcil", "eyebrows/eyebrow001/eyebrow001.png"), ("cil", "eyelashes/eyelashes01/eyelashes01.png")):
            # Ces deux-là ne donnent que leur découpe : elle peint la peau, une fois cuite.
            m = Matiere(nom)
            _, a = image(m, PACK / f)
            M[nom] = m.fin(m.n("CombineColor", {0: a, 1: a, 2: a}), 0.8)
            p = [n for n in m.t.nodes if n.type == "BSDF_PRINCIPLED"][0]
            m.t.links.new(a, p.inputs["Alpha"])
            p.inputs["Base Color"].default_value = U.srgb(0x2A1B14)
            for l in list(p.inputs["Base Color"].links):
                m.t.links.remove(l)

        self.tissu("teinte", 0xF2F2F2, 0xFFFFFF, 0xA8A8A8, 0.85, 900.0, 0.4)
        self.tissu("maille", 0x262C36, 0x4A5361, 0x0E1116, 0.95, 260.0)
        self.cuir("cuir", 0x3B2C24, 0x553F2E, 0xA07E58, 0x17110E)
        self.cuir("cuir_noir", 0x211F22, 0x302C2D, 0x7C7268, 0x0C0B0C)
        self.simple("laiton", 0xD9AE62, 0x9A7038, 0.24, 1.0, 0xF6DCA0)
        self.simple("acier", 0x7E8086, 0x6C6E74, 0.30, 1.0, 0xD8D8D6)
        self.simple("gomme", 0x1B1A1C, 0x2A2829, 0.86, 0.0, 0x5C5750, 500.0, 0.6)
        self.simple("fil", 0xB7AB92, 0x93866C, 0.85)
        self.simple("fil_sombre", 0x1B2230, 0x2A3344, 0.85)
        self.simple("fil_cuir", 0xC49A62, 0xA27A48, 0.80)

        m = Matiere("soulier")
        d = PACK / "clothes/shoes04"
        lieu = m.lieu()
        c, _ = image(m, d / "shoes04_diffuse.png")
        c = m.mele(1.0, m.mele(0.35, c, 0x4A3A30), 0xF0DCCB, "MULTIPLY")
        arete = m.fois(m.arete(0.003, 6), m.seuil(m.bruit(lieu, 110.0, 6.0), 0.32, 0.60))
        c = m.mele(m.fois(arete, 0.7), c, 0x8C7058)
        terre = m.fois(m.seuil(m.n("SeparateXYZ", {0: lieu}, sortie=2), 0.075, 0.0), m.seuil(m.bruit(lieu, 55.0, 6.0), 0.30, 0.62))
        c = m.mele(m.fois(terre, 0.55), c, 0x7A6B55)
        nn, _ = image(m, d / "shoes04_normal.png", None, True)
        M["soulier"] = m.fin(c, m.lerp(terre, m.plus(0.42, m.fois(m.bruit(lieu, 80.0, 5.0), 0.26)), 0.88), 0.0, m.bosses(m.bruit(lieu, 420.0, 5.0), 0.3, 0.0010, m.n("NormalMap", {"Strength": 1.0, "Color": nn}, uv_map="uv")))

        # Cheveux : une masse sculptée, des mèches de plusieurs bruns.
        m = Matiere("cheveux")
        lieu = m.lieu()
        k = porte(m, "meche")
        c = m.mele(k, *cheveux)
        c = m.mele(m.fois(m.seuil(m.creux(0.010), 0.35, 0.95), 0.8), c, 0x150C08)
        M["cheveux"] = m.fin(c, m.plus(0.50, m.fois(k, 0.10)), 0.0, m.bosses(m.bruit(lieu, 500.0, 3.0), 0.3, 0.0005))

    def tissu(self, nom, base, use, sombre, rug=0.86, trame=700.0, plis=1.0):
        """Toile serrée : foncée dans les creux, pâlie sur les arêtes et le long des coutures."""
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 7.0, 6.0), 0.30, 0.75), base, use)
        c = m.mele(0.5, c, base)
        cou = porte(m, "couture")
        frotte = m.fois(m.plus(m.fois(cou, 0.9), m.fois(m.arete(0.006, 6), 0.8)), m.seuil(m.bruit(lieu, 120.0, 5.0), 0.30, 0.62))
        c = m.mele(m.fois(frotte, 0.55), c, use)
        creux = m.seuil(m.creux(0.030, 10), 0.35, 0.95)
        c = m.mele(m.fois(creux, 0.50), c, sombre)
        c = m.mele(m.fois(m.seuil(m.bruit(lieu, trame, 2.0), 0.42, 0.70), 0.16), c, use)
        terre = m.fois(m.seuil(m.bruit(lieu, 16.0, 6.0, 0.65), 0.52, 0.74), 0.22)
        c = m.mele(terre, c, 0x6E6250)
        h = m.plus(m.fois(m.bruit(lieu, trame, 2.0), 0.4), m.fois(m.bruit(m.place(lieu, (1, 1, 0.45)), 45.0, 5.0), plis))
        self[nom] = m.fin(c, m.lerp(m.fois(frotte, 0.6), rug, 0.70), 0.0, m.bosses(h, 0.40, 0.0025))

    def cuir(self, nom, a, b, use, sombre, rug=0.42):
        m = Matiere(nom)
        lieu, uv = m.lieu(), m.uv()
        c = m.mele(m.seuil(m.bruit(lieu, 22.0, 6.0), 0.32, 0.72), a, b)
        arete = m.fois(m.arete(0.003, 6), m.seuil(m.bruit(lieu, 90.0, 6.0), 0.32, 0.60))
        c = m.mele(m.fois(arete, 0.75), c, use)
        sale = m.fois(m.seuil(m.creux(0.014), 0.40, 0.88), 0.75)
        c = m.mele(sale, c, sombre)
        g = m.fois(m.gris(m.peinte(self.rayures, m.place(lieu, (8.0, 8.0, 8.0)))), m.seuil(m.bruit(lieu, 14.0), 0.40, 0.62))
        c = m.mele(m.fois(g, 0.35), c, use)
        r = m.lerp(sale, m.plus(rug, m.fois(m.bruit(lieu, 70.0, 5.0), 0.30)), 0.85)
        self[nom] = m.fin(c, r, 0.0, m.bosses(m.plus(m.bruit(lieu, 420.0, 5.0), m.plus(m.fois(g, -0.6), m.fois(m.bruit(m.place(lieu, (1, 1, 2.5)), 60.0, 4.0), 0.8))), 0.45, 0.0014))

    def simple(self, nom, a, b, rug, metal=0.0, use=None, grain=300.0, force=0.3):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 90.0, 5.0), 0.35, 0.70), a, b)
        if use is not None:
            c = m.mele(m.fois(m.arete(0.0015, 6), m.seuil(m.bruit(lieu, 160.0, 5.0), 0.30, 0.58), 0.85), c, use)
        sale = m.fois(m.seuil(m.creux(0.010), 0.45, 0.92), 0.65)
        c = m.mele(sale, c, 0x2A2520)
        r = m.lerp(sale, m.plus(rug, m.fois(m.bruit(lieu, 50.0, 6.0), 0.18)), 0.85)
        self[nom] = m.fin(c, r, m.fois(metal, m.inv(m.fois(sale, 0.8))), m.bosses(m.bruit(lieu, grain, 3.0), force, 0.0006))
