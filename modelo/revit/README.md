# Revit building to website

Run again whenever the Revit model changes. Everything runs from the repository root in PowerShell.

1. In Revit, export the whole model to `modelo/edificio-final.ifc`: **File > Export > IFC**, setup **IFC4 Reference View [Arquitectura]**, and under *Modify setup > Geographic reference* set the coordinate base to **Project Base Point**. About 15 minutes; Revit shows "not responding" meanwhile.
   The final model (2026-12-14) needs no special view: the building and the furniture are read apart, and `classify.py` turns the ~17k lattice blocks into panels.
   Do the same with `VIVIENDA COLECTIVA (1) (1).rvt` into `modelo/edificio-planta-baja.ifc`: the team works on two copies and only this one has the finished ground floor. `with_ground` in `classify.py` joins them: the west ground floor and its duplexes come from this copy, the floors above from the main one lowered 2.1 m (`DROP`) so they rest on it, and the east ground floor gets only what the main copy lacks. The team still has to confirm the real height of the west block.
2. Once, create the Python environment:
   ```powershell
   python -m venv "$env:USERPROFILE\ifcenv"
   ```
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\pip.exe" install ifcopenshell numpy shapely
   ```
3. Read the furniture of each file (about 5 minutes each), then join everything (about an hour):
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\python.exe" modelo\revit\furniture.py modelo\edificio-final.ifc "$env:TEMP\furn_a.pkl"
   ```
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\python.exe" modelo\revit\furniture.py modelo\edificio-planta-baja.ifc "$env:TEMP\furn_b.pkl"
   ```
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\python.exe" modelo\revit\classify.py modelo\edificio-final.ifc modelo\edificio-planta-baja.ifc "$env:TEMP\furn_a.pkl" "$env:TEMP\furn_b.pkl" "$env:TEMP\parts.pkl"
   ```
   It stops if a prototype's dwelling comes out without walls or furniture.
4. Add the client corrections that Revit lacks and clean the geometry (about a minute). Walls and slabs become closed solids that never share a surface, which is what flickers on the site; the prototypes are cut from them; hinged doors, beds and rugs are redrawn in the same place and size:
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\python.exe" modelo\revit\clean.py "$env:TEMP\parts.pkl" "$env:TEMP\clean.pkl"
   ```
5. Build the models and bake their light in Blender (about 30 minutes with an NVIDIA card). It writes four kinds of file: the building; `muebles.glb`, every piece of furniture once plus where its copies stand; `recorrido.glb`, the doors and the invisible walls of the interior walk; and `luz*.webp`, the baked light. The site downloads furniture and walk only when they are needed:
   ```powershell
   E:\blender\blender.exe -b --factory-startup --python-exit-code 3 --python modelo\revit\build.py -- "$env:TEMP\clean.pkl" modelo\maqueta-provisional.glb "$env:TEMP\edificio.glb" modelo
   ```
6. Put the building in the site model and check:
   ```powershell
   node modelo\revit\graft.mjs modelo\maqueta-provisional.glb "$env:TEMP\edificio.glb" modelo\maqueta.glb
   ```
   ```powershell
   node sitio\check.mjs
   ```
   Always replace all of these files together: the light belongs to the exact shape of the building.

Finishes, light and the walk come from the shared engine; how it works is in `engine/GUIDE.md`.
`maqueta-provisional.glb` is the site with the old placeholder building. Always graft onto it: it never changes.

The `.ifc` files stay out of the repository (118 MB together): keep them locally or export them again.

## Review when the final model arrives

| Constant | File | Why |
| --- | --- | --- |
| `FLOORS`, `ROOFS` | `classify.py` | Level heights of each block |
| `SHAFTS` | `classify.py` | Lift positions, read off the plan; Revit has no lifts yet |
| `DWELLINGS` | `classify.py` | The dwelling that shows each prototype, with its outline and floor. 3, 5, 6, 7 and 8 match the furnished samples of the earlier export wall by wall, 4 nearly; 1 and 2 stand in the closest dwelling. If they move, change `cut` (floor + 1.25 m) in `sitio/sections.json` too |
| dwelling zones | `classify.py` | Assumed: A duplex, B top-floor flats, C studios |
| `muros_RF60`, `muros_RF120` | `classify.py` | Assumed: dwelling walls and lift shafts; Revit has no fire rating |
| `lifted` | `classify.py` | West tables and beds sit 0.4 m below their floor in Revit; they are raised here. Remove it once Revit is fixed |
| `footing`, `within_site` | `classify.py` | Plinth from the flat ground floors down to the sloping terrain, assumed since Revit has none; Revit's flat car park and booths are left out because the site draws them on the terrain |
| `COURTYARD`, `courtyard` | `classify.py` | Ground slabs stop under the floors above, so none covers the garden; the two benches rise to the terrain and Revit's north oval deck is left out because the site draws it. Keyed by Revit number |
| `SHAPED` | `build.py` | Families drawn with their real shape instead of a box, with their triangle limit: sloped, turned or curved pieces become solid blocks otherwise |
| `entrances`, `outdoors` | `sitio/viewer.js` | Revit has no door in the glazing of the east and patio entrances: the tour opens one pane of each, given by its two ends in plan metres. If a pane moves, the browser console says `No glass pane to open`. `outdoors` is where a visit can start outside |
| `CANOPIES`, `CANOPY_WALLS` | `build.py` | Entrance canopies that Revit exports warped, drawn flat with straight side walls as in the team's view; heights read off that picture. Remove them once the export is right |
| `ROUND` | `classify.py` | Round stairs: both west ones come whole from the ground copy |
| `stairwells` | `classify.py` | Openings and railings of the west round stairs, repeated from the east one. Remove it once Revit has them |
| `COLORS`, facade tone | `build.py` | Client palette: Revit brick walls are the facade, navy above the stone ground floor |
| `DROP`, `SEAM`, `TURN`, `PIVOT`, `MOVE` | `classify.py` | Where both copies meet, and the 1.5 degree turn of the west block between them |
| `SHIFT` | `build.py` | Revit origin to plot origin |
| `CUT`, `SHELF` | `clean.py` | Height where the prototypes are cut, and where the wall behind a wall shelf is cut so the shelf does not float |
| `FAMILIES`, `MATERIALS` | `classify.py` | Finish of each piece of furniture, by family name or Revit material |
| `CM.1_Cama`, `Blocks_Palau Outdoor Rug`, `LAPTOP`, `M.5_Mesa` | `clean.py` | Families redrawn or moved onto their desk, found by name: if the team renames them, Revit's own shape shows |
| `WORKSHOPS` | `build.py` | Workshops outline from sheet PRE-96 |
| `MIRROR`, `LAUNDRY`, `KITCHEN`, `closet` | `clean.py` | Client corrections missing in Revit: the east laundry and cleaning room repeated on levels 2 to 4 of the west block, the east level 2 kitchen mirrored to the west one, and the wall and door of the cleaning room on the upper east levels. Remove each one once Revit has it. The zones the site paints over them are in `sitio/zoning.js` |
| `SHOP` | `classify.py` | The stationery shop takes its furniture from the ground floor export: in the main one it still floats 0.65 m above the floor. Remove it once both agree |
| `FOOD_COURT`, `BOOTH_MOVE` | `clean.py` | Client corrections missing in Revit: the 45 extra fast food tables of the CAD plan and the round booth repeated in the west block. Remove each one once Revit has it, or it will be drawn twice |

## Dwelling types: provisional

Working assumption since 2026-12-13, pending confirmation from the team.

| Type | Dwellings assigned | Tag |
| --- | --- | --- |
| A | Duplexes (two storeys) | `zona_vivienda_A` |
| B | Flats on level 4 | `zona_vivienda_B` |
| C | Remaining dwellings on levels 1 and 2, mostly studios | `zona_vivienda_C` |

If the answer differs, swap the letters in the two `zona_vivienda_` lines that assign `tags` in `classify.py`, then run steps 3 to 6 again. No new Revit export is needed while the two `.ifc` files are still there. A different grouping, not just other letters, needs a new rule there.

It shows in the website sections `zonificacion` and `tipos-vivienda`, and in the "Vivienda A/B/C" options of the free tour. The names and pictures of each type come from the sheets and do not change.
