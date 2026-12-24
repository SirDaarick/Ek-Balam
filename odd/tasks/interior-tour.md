# Interior tour, materials and reusable site

Branch `feat/interior-tour`. Local commits only; push and publishing stay with the user. Checks: `node sitio/check.mjs`, plus a browser pass.

## Specs

- **S1** "mejora al maximo el modelo y todo para que se vea muy bien, añade texturas, materiales y todo eso para mejorar muchisimo el resultado"
- **S2** "de ser posible añade un recorrido interno como si fuera un videojuego, pero manten el buen rendimiento"
- **S3** "Evalua cual es la mejor manera de mejorarlo, si solo exportandolo de revit o pasandolo por blender, si es mejor pasarlo por blender antes, hazlo"
- **S4** "mejora la ui ux para que se vea profesional como para presentarlo en un congreso de arquitectos"
- **S5** "hacer super reutilizable la pagina, para que en el futuro sea lo mas sencillo del mundo hacer una pagina como esta para cualquier proyecto arquitectonico hecho en revit o autocad"
- **S6** "haz como una guia para que cualquier agente futuro pueda hacerlo mas sencillo por que ya sepa el camino"

Standing constraints: keep what the model represents; keep the sheet content; never save the `.rvt`.

## Tasks

- [x] T1 (S1, S3) Blender step: floor/ceiling finishes, normals, baked light, doors and collision for the tour. Inline.
- [x] T2 (S1) Tileable textures generated in code and the shared material module. Inline.
- [x] T3 (S2) First-person tour: collision, doors, furniture, minimap, destinations, touch. Inline.
- [x] T4 (S4) Interface for presentation. Inline.
- [x] T5 (S5) Project data out of the code, generic viewer and one-command converter for IFC, DWG/DXF and GLB. Inline.
- [x] T6 (S6) Guide for agents. Inline.
- [x] T7 (all) Performance, phone and desktop pass. Inline.

## Log

- **L1** (2026-12-23, user, verbatim) "por favor, mejora al maximo el modelo y todo para que se vea muy bien, añade texturas, materiales y todo eso para mejorar muchisimo el resultado, de ser posible añade un recorrido interno como si fuera un videojuego, pero manten el buen rendimiento. Evalua cual es la mejor manera de mejorarlo, si solo exportandolo de revit o pasandolo por blender, si es mejor pasarlo por blender antes, hazlo para que se vea bien, ahi tengo el mcp de blender pero igual puedes usar mi computadora para utilizar blender o revit para lo que sea necesario, tienes todos los permisos. Ademas mejora la ui ux para que se vea profesional como para presentarlo en un congreso de arquitectos. Finalmente, quiero que hagas lo necesario para hacer super reutilizable la pagina, para que en el futuro sea lo mas sencillo del mundo hacer una pagina como esta para cualquier proyecto arquitectonico hecho en revit o autocad, ademas haz como una guia para que cualquier agente futuro pueda hacerlo mas sencillo por que ya sepa el camino"
- **L2** Route (S3): Revit → IFC → Blender → web. A direct Revit export has no usable material maps and no light. Blender adds both and bakes indirect light once, so the browser only pays for texture reads. Direct sun stays live because the sun study moves it.
- **L3** Textures are drawn by code on the visitor's graphics card instead of downloaded: no licences to credit and nothing to load.
- **L4** Engine committed: `fa06a41` (finishes, light, tour), `7af95a1` (one-command converter, generic page, guide), `cb54d70` (tour menu). Tests observed: `engine/check.mjs`, `names.py` pass. The converter was run on a real Revit IFC (10,716 pieces), an OBJ house, a DXF plan and the same plan as DWG; each page was opened in the browser except the DWG one, whose model has the same counts as the DXF. FBX, STL, GLB and .blend inputs use Blender's own importers and were not run.
- **L5** Browser pass of `sitio/` before the last bake: desktop and 375 px wide, no page errors; walking, wall collision, doors and room names work. Solar study, risk, fire and zoning views unchanged.
- **L6** Chairs showed spikes: Blender's collapse threw vertices away. `decimated` in `engine/blender/light.py` dissolves flat faces first and rejects results that leave the piece; the project is baked again with it.
- **L7** Final bake installed; `sitio/check.mjs` passes and `sitio/build.mjs` writes `dist/` (44.3 MB). Cost per frame inside, RTX 2060 SUPER at about 1080x607: 7-10 ms on the card, 8-13 ms of code. The steady frame rate could not be observed: the browser pane throttles the page. Phones and integrated graphics were not measured.
- **L8** Frame rate observed in a separate headless Edge, walking and turning in five rooms, RTX 2060 SUPER: 77-79 fps at 1920x1080, worst frame 21 ms. With the processor slowed 4 times: phone size 21-26 fps before and 30-39 after freezing still matrices, single-pass glass and hiding far doors; laptop size 27-35. That emulates a slow processor, not a slow graphics card. FBX, GLB, STL and .blend inputs run with the same floors and size as the OBJ; STL has no names, so no doors.
- **L9** Lower bound without any graphics card (Windows software renderer, Ryzen 5 3600, laptop size): the tour opens and runs at 2-6 fps. Dropping sharpness to half did not help, so that change was reverted: what costs there is geometry, not pixels. Real phones and integrated graphics are still unmeasured; no such device was available.
- **L10** The user tried the tour and reported it runs well (device not stated), then asked for an independent review. A fresh read-only reviewer over `14eb06f..5a4df53` found 1 blocker (leaving the tour kept its lens) and 9 smaller defects, all fixed except full offline use: three.js still comes from a CDN, though the texts now show without it. Checked: site checks, five DXF unit cases, refused folder, failed run leaves the site unchanged, missing floor, enter and leave in both pages. Doors returning to their frame were read and run without errors, not seen. The native `gentle-ai review` did not start: it asks for `gentle-ai sync`, which changes the user's global configuration.
- **L11** The user approved downloading three.js. Version 0.170.0 from the npm registry (checksum matched) now lives in `engine/web/three/` with its Draco reader; both pages, the servers, `new.mjs` and `build.mjs` use it. Checked in a headless Edge with every host but localhost unreachable: `sitio/`, `dist/` and a freshly converted DXF page load and open the tour, and the Blokey window opens. GSAP and Montserrat were not part of the approval and still come from the internet; both degrade quietly.
- **L12** The user approved Montserrat and GSAP too. The font (Western European letters, 38 KB) is in `engine/web/`, GSAP 3.12.5 in `sitio/`. With every host but localhost unreachable, `sitio/`, `dist/` and the generic page load the font and request nothing from outside; `engine/check.mjs` now fails if a page links to an outside script or style.
- **L13** The user approved fixing the weak points of the before/after captures ("Sí, corrígelos"). Floors pulled apart use the lifted light; the cover fade is smaller and the building moves right; the phone title wraps in two lines; light maps are cleaned (`grain.py`). Root cause of the grey furniture: the joined mesh for the dwellings' map stayed visible in `build.py` and shaded the later furniture bake; light for 5,177 copies was recomputed and the 16 library bookcases redrawn with books. Dashed lines on walls came from unlit faces buried 1 cm behind joints. The site's `muebles.glb`, `luz.webp` and `luz-viviendas.webp` were patched, not rebuilt from Revit. Left: a few one-pixel specks on dining-room walls.
