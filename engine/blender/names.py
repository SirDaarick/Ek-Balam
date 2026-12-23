"""Which finish a piece takes from the names its author gave it (material first, then layer, family or object), in Spanish and English."""
import re
import unicodedata

# Checked in order: the first match wins. The finishes are the ones of engine/web/finish.js.
RULES = [(tone, re.compile(rule)) for tone, rule in (
    ("vidrio", r"glass|glaz|vidri|cristal|transparen"),
    ("pasto", r"grass|cesped|pasto|lawn|jardin"), ("asfalto", r"asphalt|asfalto|pavimento"),
    ("verde", r"plant(?!a\b)|tree|arbol|veget|shrub|foliage|leaf|hoja"),
    ("techo", r"roof|azotea|cubierta|impermeab|membran|techumbre"),
    ("plafon", r"ceiling|plafon|falso techo|cielo raso|gypsum"),
    ("ladrillo", r"brick|ladrillo|tabique"), ("piedra_base", r"stone|piedra|cantera|marm|marble|granit|travert"),
    ("concreto", r"concret|hormigon|cement"), ("piso", r"\btile|loseta|ceram|porcel|azulejo"),
    ("madera", r"wood|mader|timber|\boak|roble|walnut|nogal|pine|pino|birch|maple|parquet|mdf|triplay"),
    ("acero", r"steel|acero|inox|alumi|chrom|crom"), ("oscuro", r"black|negro|rubber"), ("metal", r"metal|iron|hierro|herrer"),
    ("tela", r"fabric|tela|cloth|textil|cotton|leather|cuero|carpet|alfombra|sofa|cushion|cojin"),
    ("muro", r"wall|muro|pared|plaster|yeso|stucco|estuco|paint|pintura|aplanado"), ("losa", r"slab|losa|floor|piso|entrepiso"), ("blanco", r"white|blanco"),
)]
CLASSES = {"IfcWall": "muro", "IfcWallStandardCase": "muro", "IfcSlab": "losa", "IfcRoof": "techo", "IfcCovering": "plafon", "IfcDoor": "madera", "IfcWindow": "metal", "IfcCurtainWall": "metal",
           "IfcPlate": "vidrio", "IfcMember": "metal", "IfcRailing": "metal", "IfcColumn": "concreto", "IfcBeam": "concreto", "IfcStair": "concreto", "IfcStairFlight": "concreto", "IfcSite": "pasto", "IfcGeographicElement": "pasto"}
COLORS = {"muro": (.80, .775, .73), "piedra_base": (.62, .57, .49), "piso": (.52, .49, .44), "plafon": (.88, .87, .85), "ladrillo": (.42, .19, .11), "losa": (.60, .585, .55), "techo": (.30, .30, .31),
          "vidrio": (.45, .66, .78), "madera": (.45, .225, .10), "metal": (.09, .095, .10), "acero": (.50, .51, .52), "oscuro": (.03, .032, .036), "blanco": (.92, .92, .90), "tela": (.36, .40, .47),
          "verde": (.13, .24, .08), "pasto": (.16, .26, .08), "asfalto": (.10, .10, .11), "concreto": (.52, .51, .48)}
DOOR = re.compile(r"\bdoor|puerta")
SLIDES = re.compile(r"slid|corredi|corredera")


def plain(text):
    """Lower case, no accents, separators as spaces."""
    text = unicodedata.normalize("NFD", text or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[_\-./]+", " ", text)


def finish_of(material="", name="", cls=""):
    for text in (plain(material), None if cls in CLASSES else plain(name)):
        for tone, rule in RULES:
            if text and rule.search(text): return tone
    return CLASSES.get(cls) or "blanco"


if __name__ == "__main__":
    for want, args in (("vidrio", ("Vidrio templado",)), ("madera", ("", "Mesa_Madera")), ("muro", ("", "A-WALL-FULL")), ("muro", ("", "Muro 15cm", "IfcWall")), ("concreto", ("Hormigón armado", "x", "IfcWall")),
                       ("blanco", ("", "Planta Baja")), ("verde", ("", "Plant 03")), ("blanco", ("", "Cubo"))):
        assert finish_of(*args) == want, (args, finish_of(*args), want)
    assert DOOR.search(plain("M_Puerta-Simple")) and not DOOR.search(plain("indoor"))
    print("Names are sorted as expected.")
