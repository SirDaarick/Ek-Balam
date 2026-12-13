# Revit building to website

Run again whenever the Revit model changes. Everything runs from the repository root in PowerShell.

1. In Revit, export two IFC files to `modelo/`: **IFC4 Reference View**, coordinate base **Project Base Point**, only elements visible in the view.
   - `edificio-avance.ifc` from view `EXPORT_WEB` (building only, no furniture or terrain).
   - `edificio-completo.ifc` from view `{3D}` (furniture and the loose prototype modules).
2. Once, create the Python environment:
   ```powershell
   python -m venv "$env:USERPROFILE\ifcenv"
   ```
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\pip.exe" install ifcopenshell numpy shapely
   ```
3. Classify (about 4 minutes):
   ```powershell
   & "$env:USERPROFILE\ifcenv\Scripts\python.exe" modelo\revit\classify.py modelo\edificio-avance.ifc modelo\edificio-completo.ifc "$env:TEMP\parts.pkl"
   ```
4. Build the light model:
   ```powershell
   E:\blender\blender.exe -b --factory-startup --python modelo\revit\build.py -- "$env:TEMP\parts.pkl" "$env:TEMP\edificio.glb"
   ```
5. Put it in the site model and check:
   ```powershell
   node modelo\revit\graft.mjs modelo\maqueta-provisional.glb "$env:TEMP\edificio.glb" modelo\maqueta.glb
   ```
   ```powershell
   node sitio\check.mjs
   ```

`maqueta-provisional.glb` is the site with the old placeholder building. Always graft onto it: it never changes.

The `.ifc` files stay out of the repository (118 MB together): keep them locally or export them again.

## Review when the final model arrives

| Constant | File | Why |
| --- | --- | --- |
| `FLOORS`, `ROOFS` | `classify.py` | Level heights of each block |
| `SHAFTS` | `classify.py` | Lift positions, read off the plan; Revit has no lifts yet |
| `MODULES` | `classify.py` | Where each furnished prototype stands in Revit |
| dwelling zones | `classify.py` | Assumed: A duplex, B top-floor flats, C studios |
| `muros_RF60`, `muros_RF120` | `classify.py` | Assumed: dwelling walls and lift shafts; Revit has no fire rating |
| `SHIFT` | `build.py` | Revit origin to plot origin |
| `WORKSHOPS` | `build.py` | Workshops outline from sheet PRE-96 |
| `P1`, `LOW`, `UP` | `build.py` | Prototypes 1 and 2, drawn from sheets PRE-58 and PRE-60 |
| roofs | `classify.py` | Copied from the top floor slab; Revit has no roof yet |

## Dwelling types: provisional

Working assumption since 2026-12-13, pending confirmation from the team.

| Type | Dwellings assigned | Tag |
| --- | --- | --- |
| A | Duplexes (two storeys) | `zona_vivienda_A` |
| B | Flats on level 4 | `zona_vivienda_B` |
| C | Remaining dwellings on levels 1 and 2, mostly studios | `zona_vivienda_C` |

If the answer differs, swap the letters in the two `zona_vivienda_` lines that assign `tags` in `classify.py`, then run steps 3 to 5 again. No new Revit export is needed while the two `.ifc` files are still there. A different grouping, not just other letters, needs a new rule there.

It shows in the website sections `zonificacion` and `tipos-vivienda`, and in the "Vivienda A/B/C" options of the free tour. The names and pictures of each type come from the sheets and do not change.
