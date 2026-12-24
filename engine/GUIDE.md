# From a Revit or AutoCAD model to an interactive website

One command turns a building model into a page with a cover, a section per floor, live sun and shade, and a first-person walk through the interior with working doors.

```powershell
node engine\new.mjs path\to\model.ifc path\to\new-site --title "Project name" --author "Studio"
```
```powershell
node engine\serve.mjs path\to\new-site
```

Open http://localhost:4180. Then edit one file, `proyecto.json`, to write the story. The folder is a plain static site: upload it anywhere.

Run the first command again after every change in the CAD model. It replaces the model and the page code and never touches `proyecto.json`. The site changes only once the whole conversion has worked, and a folder with other files in it is refused.

## What to export

| You have | Export | Notes |
| --- | --- | --- |
| Revit | **IFC** (File > Export > IFC) from a 3D view with everything visible, coordinate base *Project Base Point* | Best input: brings floors, rooms, doors and materials by name. `.rvt` files open only in Revit |
| AutoCAD 3D | **FBX** (`FBXEXPORT`) | A DWG with solids (`3DSOLID`) does not carry triangles, so export FBX |
| AutoCAD flat plan | the **DWG** or DXF itself | Wall layers are raised 2.7 m (`--height`) over one floor. Layer names must contain *muro* or *wall* |
| SketchUp, Rhino, Blender, others | IFC, FBX, OBJ, GLB, STL or .blend | Name objects and materials: doors, glass and floors are recognised by name |

Options: `--light` side of the light map in pixels (by default it depends on the size; 512 is a quick draft), `--scale` when units come out wrong, `--height` for flat plans.

## What it needs once

- **Node 22+** and **Blender 4.2+**. Tested with Blender 5.3. An NVIDIA card makes the light bake much faster.
- **Python** with `pip install ifcopenshell ezdxf numpy shapely`, only for IFC, DWG and DXF.
- **AutoCAD**, only for DWG.

Programs are looked up in the usual places. Otherwise set `BLENDER`, `PYTHON` or `ACCORECONSOLE` to the full path.

## proyecto.json

The first run writes a complete draft. Every key except `title` and `sections` is optional.

| Key | What it does |
| --- | --- |
| `title`, `author`, `lang` | Names shown on the page |
| `north` | Degrees that turn the compass needle, when north is not up in the drawing. The sun does not follow it |
| `colors` | `primary`, `deep`, `ink`, `accent`, `line`: the palette of the interface |
| `paint` | New colour for a finish: `{"muro": "#e8e2d6"}` |
| `swap` | Another texture for a finish: `{"losa": "piso"}` |
| `finishes` | A photo as texture: `{"ladrillo": {"image": "imagenes/ladrillo.webp", "metres": 2}}`, where `metres` is the real width of the photo |
| `ground` | Finish of the terrain: `pasto`, `asfalto`, `concreto`. Plain and light by default |
| `cut` | Height above the floor where plans are cut, 1.5 m by default |
| `tour.start`, `tour.spots`, `tour.labels` | Where the walk starts, its destinations and its texts |
| `labels` | Texts of the page itself, for another language |

Each entry of `sections` is one stop of the story:

```json
{ "id": "comedor", "menu": "Comedor", "kicker": "Planta baja", "title": "Comedor", "text": "One paragraph, or a list of them.",
  "figures": [["120 m²", "de superficie"]], "list": ["First point"], "image": { "src": "imagenes/comedor.webp", "alt": "...", "caption": "..." },
  "side": "right", "level": 0, "walk": "Comedor", "view": { "azimuth": 35, "elevation": 40, "zoom": 1.5, "target": [4, -2, 1] } }
```

- `level` cuts the building at that floor: 0 is the first of `modelo/modelo.json`.
- `walk` adds a button into the interior: `true`, or the label of a destination.
- `view`: `azimuth` 0 looks from the south and 90 from the east; `elevation` 90 looks straight down; `target` is `[x, y, z]` in metres as in the drawing, from the centre of the building.

A destination of `tour.spots` is `{ "label": "Comedor", "level": 0, "z": 0, "box": [x0, y0, x1, y1] }`, in the same metres. Without it, the IFC rooms are used, or open places found on each floor. Copy the ones in `modelo/modelo.json` and give them their real names: it is the cheapest improvement you can make.

## How it works

```
CAD model ─ read.py ─ blender/convert.py ─ modelo/ ─ web/site.js + proyecto.json
            names,     finishes, doors,     GLB,      page, sun, floor cuts,
            floors     baked light          light     interior walk
```

| File | Role |
| --- | --- |
| `new.mjs` | The command: finds the programs, runs the steps, writes the first `proyecto.json` |
| `read.py` | IFC and DXF to triangles with names |
| `blender/names.py` | Recognises finishes and doors by name, in Spanish and English. **Extend this first** when something gets the wrong material |
| `blender/convert.py` | Any model to `modelo.glb`, light maps, floors, destinations and collision walls |
| `blender/light.py` | Baking: bounced light only, in a map for flat pieces and per vertex for the rest |
| `web/finish.js` | Materials: textures drawn by code on the graphics card, baked light, sky |
| `web/tour.js`, `web/collision.js` | The walk: doors, stairs, map, touch controls |
| `web/site.js`, `site.css`, `index.html` | The generic page |

### Why Blender and not a direct export

Revit's own exports carry no usable textures and no light, and thousands of separate pieces that are slow to draw. Blender adds light bounced between walls, computed once, so the browser only reads a picture. The direct sun stays live, which keeps moving shadows possible. Textures are code: nothing to download, no licences to credit.

## When something looks wrong

| You see | Do this |
| --- | --- |
| Wrong material | Read its name in the CAD file and add the word to `RULES` in `blender/names.py`, or use `swap` |
| Building tiny or huge, or "no closed outline" in a flat plan | `--scale 0.001` for millimetres, `0.0254` for inches |
| A floor is missing, or there are too many | A floor counts with at least 12% of the largest one's area, a fifth of it roofed and 2.2 m from the next. Look at the `LEVELS` line of the output |
| A door does not open | Its object must be called *door* or *puerta*. In OBJ, STL and flat plans doors often do not exist as objects |
| No button for the interior | No open place was found. Write `tour.spots` by hand |
| Stains or blur on walls | Raise `--light` to 4096 |
| Texts but no model, "La vista 3D no está disponible" | the site folder is missing `engine/three/` (run `new.mjs` again) or the page was opened as a file: it needs a server, `node engine/serve.mjs <site-folder>`. It does not need internet |
| Slow on phones | The converter keeps about 350,000 triangles. Lower `BUDGET` in `blender/convert.py` |
| A flat plan comes out empty | Put the walls on a layer with *muro* or *wall* in its name, drawn as closed outlines or double lines up to 0.6 m apart |

## For agents

1. Run `new.mjs` with `--light 512` first: it is fast and shows whether floors, doors and scale are right. Do the full bake last, in the background.
2. Read the `LEVELS`, `DOORS` and `DONE` lines before looking at pictures.
3. Check in a browser: cover, each floor, the interior, and a phone width. Walk through a door.
4. Change `proyecto.json` for content, `names.py` for materials. Change the engine only for what every project needs, then run `node engine/check.mjs` and `python engine/blender/names.py`.
5. Ask the author for texts, areas and the north. Never invent project data: the draft only states what was measured in the model.

Traps already paid for:

- GLB meshes must not share a surface: two walls in the same plane flicker. `convert.py` removes hidden and repeated faces.
- Do not simplify thousands of pieces one by one in Blender; it takes hours. Join them by finish and simplify once.
- Simplification can throw a vertex far away, seen as spikes on chairs. `decimated` in `light.py` rejects those results.
- Do not use mipmaps on the light map: light bleeds between neighbouring pieces.
- Every bake is cleaned by `blender/grain.py`. To clean a map again without baking: `python engine/blender/grain.py luz.webp luz.webp`.
- Furniture baked in place must be hidden from later bakes (`hide_render`), or its own copy closes the light off and everything turns grey.
- Never turn on `logarithmicDepthBuffer` in three.js: it undoes the antialiasing where pieces meet and draws dots and dashed lines along every joint. Move the near plane with the distance instead.
- Baked light is stored at half its value. The page doubles it.
- Browser frame rates mean nothing while Blender is baking on the same card, or in a browser pane that is hidden: it throttles the page. Measure in a separate browser window.
- On slow processors the cost is the number of separate pieces, not triangles. During the walk the scene stays still (`matrixWorldAutoUpdate = false`), so anything new that moves must update its own matrix.

## The Ek'Balam site

`sitio/` is a hand-made page for one project, with sheets, prototypes, sun study and zoning on top of this same engine (`finish.js`, `tour.js`, `collision.js`, `light.py`). Its model is rebuilt with `modelo/revit/README.md`. Look there for ideas that go beyond the generic page.
