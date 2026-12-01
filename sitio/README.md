# Local architecture presentation
## Vercel deployment
Import the Git repository with its root directory set to `.`. The root Vercel configuration runs `node sitio/build.mjs` and serves `dist`. Commit the site sources and images, `contenido/terreno.json`, `modelo/maqueta.glb` and `vercel.json`; do not commit the generated output. Visitors load the model automatically at `/modelo/maqueta.glb`. No backend or environment variables are required. For public access, share the production URL and ensure Deployment Protection does not restrict production visitors.

## Local preview
Start with node serve.mjs from this directory; open http://127.0.0.1:4173/. No install or build step. The loopback server serves only the listed site files, numbered page images and the external ../modelo/maqueta.glb. Three.js, Draco, GSAP and Montserrat are fetched from their configured CDNs; the narrative does not require the renderer.
## Content and camera contract
`sections.json` orders 57 states: the cover, six PDF sections with dividers and numbered items, credits, and free exploration. The shared item V.5 includes prototypes 5–7; V.8 retains its printed number. Every state provides a stable id, Spanish title and copy, panel side, camera position and target (Three.js XYZ, Y up). With focus set, both vectors are offsets from the named object's world-space bounding-box center. hide/show/isolate use GLB node names and include descendants. The first numbered JPG is the visible sheet; its `key` is the panel key (empty on unnumbered pages). The gallery and full-size link use the same web copy, omitting the superseded maximum-dwellings line without changing the source PDF. The project count is “98 viviendas (provisional)”. Team-only discrepancies are recorded in `contenido/observaciones.md`; tables stay readable without WebGL. Some features described in the sheets are not modeled. No geographic markers, dimensions or compliance verdicts should be inferred from placeholder geometry.
## Presentation controls
Use Right, Page Down or Space to advance; Left or Page Up to go back; Home/End for the cover/free view; F to toggle fullscreen. Form controls retain their own keys. Click a sheet to open the gallery, use the arrows or buttons to browse, and press Escape to return to the thumbnail. Click the image to zoom 2× and drag to pan. Reduced motion disables the cover orbit and smooth navigation. On phones, scroll inside the lower panel to read the full sheet entry.

## Camera interaction
Drag the exposed model to orbit in any 3D section, including the solar study. The +/- buttons and pinch zoom change camera distance; reset restores the section view without restarting its simulation. The mouse wheel and vertical touch swipes scroll the guided story. Free exploration keeps wheel zoom and element picking. Location maps remain scrollable.

## Checks
Run node check.mjs for section count, camera vectors, GLB references and sheet files. Test the cover, side changes, free exploration, keyboard index and document-only mode in a browser after changing the interface.

The first two location SVGs trace PRE-00. At neighborhood and parcel scales the blue six-vertex boundary, 1,360 street-edge segments and nearby building footprints are orthographic projections of the editable model in the same local frame (X eastward on the drawing, Y inverted for SVG). Both maps use the same translation and uniform scale. Only the outlying neighborhood remains schematic. The final diagram also projects the model’s 24 grid axes. These orientation maps are not new surveys.

In the topography section, select either cut on the model or in the panel to read its relative-elevation profile. The curves and cut markers are scoped to this study. In the centroid section the selector switches between the grid and the construction lines without moving the camera; the centroid remains visible in both. The profile selector and the two source diagrams remain usable without WebGL.

Topography now opens on the isolated relief model. Drag to orbit or use the side-view shortcut. Each horizontal band on the exposed display base marks one relative metre. The 4× height control changes display scale only; clicking the colored surface reports an interpolated local elevation. Grey margins have no determined height. Other chapters use the original flat study terrain.
