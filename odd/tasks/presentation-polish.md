# Presentation polish: follow the PDF index and improve UI/UX
Objective: make the site present the project in the same order and wording as the source PDF, and look/behave like a presentation the team can project in class.
Branch: `feat/presentation-polish` (from `master`) · Delivery: work-unit commits, no push · Runner: `node sitio/check.mjs` + headless Edge screenshots.

## Context (read before working)
- Read `HANDOFF.md` sections 2, 6 ("Content fidelity" and "Layout and visual style") and 7. They are binding. Site copy is Spanish; code, identifiers and comments are English.
- Site files: `sitio/index.html`, `sitio/study.css`, `sitio/story.js` (narrative, index, panels), `sitio/viewer.js` (Three.js scene; reacts to the `study:section` event), `sitio/sections.json` (38 section states), `sitio/check.mjs` (checks), `sitio/serve.mjs` (local server at http://127.0.0.1:4173/).
- Source PDF: `METODOLOGÍA EQUIPO 1...pdf` (97 pages). Text is extractable with `pypdf` (run Python WITHOUT `-I`; packages live in the user site). Pages render with PyMuPDF (`import pymupdf`). Do not modify the PDF.
- Never change GLB node names or the scene-state fields (`camera`, `target`, `focus`, `hide`, `show`, `isolate`, effects) of an existing section unless a spec says so. Reordering sections is fine; their scene states move with them.

### PDF page → sheet key map (verified 2026-12-01)
| Page | Key | Page | Key | Page | Key |
|---|---|---|---|---|---|
| 01 | cover | 20 | PRE-08 | 43–52 | PRE-26…PRE-35 |
| 02 | index | 21 | PRE-09 | 53 | divider "ESTUDIO DE NORMATIVIDAD" |
| 03 | PRE-00 | 22 | PRE-10 | 54–75 | PRE-36…PRE-57 (76 = PRE-57 cont.) |
| 04 | PRE-01 | 23 | PRE-11 | 77 | divider "PROPUESTAS DE PROTOTIPOS" |
| 05 | PRE-02A | 24 | PRE-11-A | 78–92 | PRE-58…PRE-72 |
| 06 | PRE-02B | 25 | PRE-12 | 93 | divider "PROPUESTA DE ZONIFICACIÓN" |
| 07 | PRE-03 | 26 | (no key) | 94–97 | zonification sheets (UAM context, no key) |
| 08 | PRE-04 | 27 | PRE-13 | | |
| 09 | PRE-05 | 28 | PRE-13-A (not exported yet) | | |
| 10 | PRE-06 | 29 | PRE-14 (not exported yet) | | |
| 11 | PRE-07 | 30 | divider "ESTUDIO DE MERCADO" | | |
| 12–14 | PRE-07-A, B, C | 31–33 | PRE-15, 16, 17 | | |
| 15–16 | PRE-07 (D, E) | 34–39 | PRE-18…PRE-23 | | |
| 17–19 | PRE-07-F, G, H | 40–41 | PRE-24, PRE-25 | | |
| | | 42 | divider "ESTUDIO DE ÁREAS" | | |

Exported images today: `sitio/laminas/page-NN.jpg` for most pages. Missing: 01, 02, 28, 29, 30, 42, 53, 77, 93. Export the ones a task needs with PyMuPDF at the same size/quality as the existing JPGs (check one with Python to match width).

### Current problems found (evidence)
- Chapters in `story.js` (`titles`) are invented ("El proyecto", "El sitio", "Normativa", "Concepto", "El edificio", "Prototipos", "Mercado y viabilidad", "Referentes") and do not follow the PDF index (Secciones I–VI). Violates HANDOFF content-fidelity rule 1.
- Section titles are editorial ("Sol, viento y vida de barrio", "Una estimación por verificar") instead of the sheet titles. Violates rule 1.
- Disclaimer/commentary phrases remain in `sections.json` (rule 3): `riesgo` ("no sustituyen una evaluación del suelo"), `numero-viviendas` ("La densidad está por confirmar"), `emplazamiento` ("no acredita esas dimensiones"), `niveles` ("no representa su distancia real"), `prototipo-4` ("requiere revisión"), `viabilidad` ("Una estimación por verificar", "parece calculado"), `recorrido-libre` ("de forma aproximada … no un levantamiento"), `poligonal` ("cota aproximada" is UI help; keep only if it is an instruction for the control).
- The sheet image is only shown as a visible preview for `concepto`, `anexo` and prototypes; elsewhere it is hidden inside a `<details>`, and "enlarge" opens a new tab. Violates rule 5 and breaks the presentation flow.
- The cover is a boxed text card on the left with the model secondary; the page is a white void until the GLB loads ("Preparando la maqueta…").
- At 390 px wide (headless capture) the cover panel appears clipped on the right; verify in a real mobile emulation.
- No keyboard way to advance section by section while presenting.
- `contenido/observaciones.md` does not exist yet (rule 7).

## Specs
S1. **Order and grouping follow the PDF index (page 02).** The story is grouped into the six sections, using these exact names:
  - "SECCIÓN I: METODOLOGÍA Y ANÁLISIS DE SITIO"
  - "SECCIÓN II: ESTUDIO DE MERCADO"
  - "SECCIÓN III: ESTUDIO DE ÁREAS Y MODELOS ANÁLOGOS"
  - "SECCIÓN IV: NORMATIVIDAD DE EDIFICACIÓN Y VIVIENDA (CEV)"
  - "SECCIÓN V: PROPUESTAS DE PROTOTIPOS ARQUITECTÓNICOS Y EVALUACIÓN NORMATIVA"
  - "SECCIÓN VI: PROPUESTA DE ZONIFICACIÓN DE CONJUNTO"
  The cover comes first and "Recorrido libre" stays last, outside the six sections. Mapping of existing section ids (keep the ids; add fields `section` (roman numeral), `item` (index number as on page 02) and `key` (PRE-xx or empty)):
  | Index item (verbatim from page 02) | Existing ids (in this order) | Sheets |
  |---|---|---|
  | I.1 "Datos Generales y Localización del Predio" | `localizacion` | PRE-00 |
  | I.2 "Análisis de Sitio (Lámina PRE-01)" | `analisis-sitio` | PRE-01 |
  | I.3 "Topografía y Cuadro de Construcción" | `poligonal` | PRE-02A, PRE-02B |
  | I.4 "Riesgo y Vulnerabilidad" | `riesgo` | PRE-03 |
  | I.5 "Infraestructura Urbana" | `infraestructura` | PRE-04 |
  | I.6 "Imagen Urbana e Hitos" | `imagen-urbana` | PRE-05 |
  | I.7 "Flora y Fauna Local" | `flora-fauna` | PRE-06 |
  | I.8 "Normatividad de Ordenamiento Territorial y Edificación" | `cos-cus`, `alturas`, `absorcion`, `instalaciones-azotea`, `numero-viviendas`, `accesibilidad`, `incendio`, `circulacion-vertical` | PRE-07…PRE-07-H |
  | I.9 "Programa Arquitectónico (Lámina PRE-08)" | `programa` | PRE-08 |
  | I.10 "Geometrización y Trazos Reguladores" | `reticula` | PRE-09, PRE-10 |
  | I.11 "Proceso Conceptual y Volumetría" | `concepto`, `volumetria` | PRE-11…PRE-14 (add pages 28–29) |
  | II.1–II.3 "Justificación y Análisis Regional" / "Radio de Influencia y Conectividad" / "Perfil del Usuario Estudiantil" | split `usuario` into one section per sheet, same scene state | PRE-15, PRE-16, PRE-17 |
  | II.4 "Análisis Comparativo de Oferta Análoga" | `oferta-analoga` | PRE-18…PRE-23 |
  | II.5 "Tabla Comparativa de Repercusión de Costos" / II.6 "Pro Forma Financiera Preliminar" | split `viabilidad` into two, same scene state | PRE-24, PRE-25 |
  | III.1–III.3 "Análisis de Unidades Tipo en Proyectos Análogos (Vivienda Santo Domingo)" / "Dimensionamientos Mínimos de Mobiliario y Locales" / "Análisis del Referente Internacional VM Houses (BIG Architects)" | split `anexo` into three; assign PRE-26…PRE-35 by reading each sheet | PRE-26…PRE-35 |
  | IV.1–IV.7 (the seven CEV items on page 02, verbatim) | split `fichas-normativas` into the IV items; `emplazamiento` is IV.4 "Emplazamiento, Alturas y Patios de Iluminación" | PRE-36…PRE-57 (assign by reading each sheet) |
  | V.1–V.8 (prototype items on page 02, verbatim; "Prototipo 5-7 — Departamento Compartido" groups 5, 6, 7) | `prototipo-1`…`prototipo-8` | PRE-58…PRE-72 |
  | VI.1–VI.4 "Análisis de Contexto Urbano y Macrozona" / "Zonificación" / "Esquema Cromatico de Zonificación y Niveles" / "Prototipos de dormitorios y departamentos" | `zonificacion`, `niveles`, `jardin` attached to the VI item whose sheet (pages 94–97, 26) they show; add a section for any VI item with a sheet but no section yet, using a still overview camera | pages 26, 94–97 |
  New sections created by splits reuse the parent's scene state. Copy the index spelling exactly, including "Cromatico" without accent.
S2. **Titles and text come from the sheets.** Each section `title` is the sheet's own title (uppercase as on the sheet, e.g. "ANÁLISIS DE SITIO", "RIESGO Y VULNERABILIDAD"). Body text uses the sheet's wording and data extracted with `pypdf`; no paraphrased new claims, no rhetorical questions, nothing that is not on the sheet. Keep each panel body short (≤ ~70 words); longer sheet text goes in a "Ver más" disclosure.
S3. **No commentary or disclaimers in the body.** Remove every phrase listed under "Current problems found" and any other "requiere revisión", "por verificar", "parece calculado", "no sustituye", "no acredita", "no representa", "aproximad", "por confirmar". Verdicts are the sheet's own ("Pasa" stays "Pasa"). The only global note is the footer "Volumetría de estudio · entorno aproximado". UI instructions for controls (e.g. "toca la superficie para consultar una cota") are allowed.
S4. **Dwellings:** show "98 viviendas" as the project figure, marked provisional as the team confirmed ("98 viviendas (provisional)"). Never publish "409". The normative figure from PRE-07-A (136 factibles, ≤ 200.37 m² c/u) may appear as the sheet states it.
S5. **Inconsistencies go to `contenido/observaciones.md`** (create it, Spanish, for the team), never on the site. Seed it with: side 24.04 vs 24.40 m (PRE-02B); 409 vs 136 dwellings; PRE-25 construction cost uses the 6,812.52 m² footprint instead of 27,250.06 m²; prototype 5 kitchen 11.20 m² vs 14.60 m²; prototype 4 vestibule 0.90 m vs 1.20 m; plus anything new found while extracting text.
S6. **Index UI mirrors the PDF.** Left rail shows roman numerals I–VI (plus a cover mark at top and a 3D/"Explorar" mark at bottom) instead of 00–08; each shows its full section name as a tooltip on hover and focus. The drawer lists the six sections with their items numbered as on page 02 ("1. Datos Generales y Localización del Predio"…). The header quick links point to: "Sitio" (I.1), "Mercado" (II.1), "Prototipos" (V.1), "Zonificación" (VI.1), "Explorar en 3D".
S7. **Section dividers like the PDF.** Before the first item of Sections II–VI, insert a full-viewport divider section that reproduces the PDF divider style: wide-letter-spaced uppercase title ("E S T U D I O  D E  M E R C A D O", etc. — use CSS `letter-spacing`, not literal spaces, so screen readers read words), the section numeral and name, in the blue palette, overlaid on the scene without an opaque background so the model stays visible (the project keeps the protagonism, L4); the camera pulls back to an overview of the model. Section I gets its divider right after the cover.
S8. **Panel header like a sheet title block.** Each panel shows: eyebrow "SECCIÓN I · 3" (section numeral · item), the sheet key as a chip ("PRE-02A"), then the title. The footer folio shows "PRE-xx · <title>" for the current section.
S9. **Sheet always visible + lightbox.** Every section with sheets shows its first sheet as a visible thumbnail in the panel (not hidden in a disclosure). Clicking any sheet opens an in-page lightbox (`<dialog>`): image fitted to the viewport, caption with key and title, prev/next across that section's sheets with a counter ("2 / 6"), ←/→ keys, Esc to close, focus returns to the trigger, and a link "Abrir lámina original" to the JPG. Clicking the image toggles 2× zoom with drag-to-pan. Respect `prefers-reduced-motion`.
S10. **The project is the protagonist of the cover (user, L4).** Do NOT replicate the PDF cover. The cover is a full-viewport hero where the 3D model is the main element: no white boxed panel, no team list, no data box. The model is framed large and centered (adjust the `portada` camera so the building fills most of the viewport) and slowly orbits (static under `prefers-reduced-motion`). Overlaid directly on the scene, bottom-left, without a card: the title "VIVIENDA COLECTIVA ESTUDIANTIL" (large, Montserrat Bold, uppercase), one line "Culhuacán, Coyoacán · Ciudad de México", one primary button "Iniciar recorrido" (to the first section) and one secondary link "Explorar en 3D". A small scroll cue at the bottom center. Keep the title legible over the model with a subtle white gradient behind the text area only. The header is transparent/minimal on the cover. Credits move out of the cover: add a short "Créditos" section just before "Recorrido libre" with "Composición Arquitectónica VII · Equipo 1 · 7AM02", the four team members, "Profesora: Ing. Arq. Martínez León María del Pilar", "Instituto Politécnico Nacional · ESIA Unidad Tecamachalco" (exact spelling from pages 01 and 03); the footer line "Equipo 1 · 7AM02 · Composición Arquitectónica VII" stays. The PRE-00 data (superficie 13,625.03 m², uso habitacional, 4 niveles, 50% área libre mínima, densidad B, COS 6,812.515 m², CUS 27,250.06 m², "98 viviendas (provisional)" per S4) goes as stat tiles in I.1 `localizacion`, not on the cover.
S11. **Key figures as stat tiles.** Where a sheet gives headline numbers (PRE-00 data in `localizacion`, `cos-cus`, `numero-viviendas`, II.5/II.6 costs), render them as a row of 2–4 tiles (big number + small label) above the text. Values only from the sheet.
S12. **Verdict badges.** In tables, cells whose full text is "Pasa", "Cumple", "No pasa" or "No cumple" (case-insensitive) render as pills: pass = `--accent` blue on light blue, fail = one semantic red (`#b3261e` on `#fbeaea`). Text stays readable without color.
S13. **Presentation keys.** →, PageDown and Space go to the next section; ←, PageUp to the previous; Home/End to cover/last; "F" toggles fullscreen. Ignore keys while focus is in an input, select, button-with-own-keys, or open dialog. Smooth scroll unless reduced motion. A discreet hint in the footer: "← → para avanzar · F pantalla completa" (hidden on touch devices).
S14. **Loading state.** While the GLB loads, the caption shows progress ("Cargando maqueta · 42%") using the loader's progress callback, and the empty canvas shows a light placeholder (faint grid or the site outline) instead of a white void. On failure keep the existing "Vista sin 3D" message.
S15. **Mobile.** At 390×844 and 360×740: no horizontal page scroll, the panel never clipped, rail ≤ 36 px, panel works as a bottom sheet (max-height ~55svh, scrolls internally), thumbnails and stat tiles stack, lightbox works with swipe-free buttons. Touch targets ≥ 44 px.
S16. **Checks stay green.** `node sitio/check.mjs` passes; update it for the new section count and add checks: every non-divider section has `section`, `item`; every `key` matches a sheet image that exists; no section text contains "409" or any S3 phrase; section order follows S1.

## Tasks
| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S4, S16 (order/ids/fields only) — restructure `sections.json` and `story.js` grouping; export missing pages 28, 29 | inline (Codex) | done | 94501a1 |
| T2 | S2, S3, S5 — sheet titles and text, remove disclaimers, create `contenido/observaciones.md` | inline (Codex) | done | 289e32d |
| T3 | S6, S7, S8 — rail, drawer, header links, dividers, panel header, folio | inline (Codex) | done | b3a7ae3 |
| T4 | S9 — visible sheet thumbnail + lightbox | inline (Codex) | done | 4b5b13f |
| T5 | S10, S11, S12 — cover, stat tiles, verdict badges | inline (Codex) | done | fc1590a |
| T6 | S13, S14, S15 — presentation keys, loading state, mobile | inline (Codex) | done | 15b7ff1 |
| T7 | S16 — final checks, screenshots, docs (`sitio/README.md` content/keys sections) | inline (Codex) | done | d1d16a5 |

Priority if time runs out: T1 → T2 → T4 → T3 → T5 → T6 → T7. Each task ends with its own commit, so partial progress is still usable.

## Verification (per task, and all at the end)
1. `node sitio/check.mjs` → must pass.
2. Start `node sitio/serve.mjs` (from `sitio/`), capture headless Edge screenshots (`msedge --headless=new --hide-scrollbars --virtual-time-budget=15000 --window-size=W,H --screenshot=<file> http://127.0.0.1:4173/#<id>`) at 1440×900 and 390×844 for: cover, one divider, `poligonal`, `cos-cus`, a prototype, a Section VI item. Save screenshots OUTSIDE the repo (in `%TEMP%`). Stop the server afterwards. WebGL may not render headless; judge layout only.
3. Search `sitio/sections.json` for "409" and the S3 phrases → zero hits.
4. Keyboard: Tab reaches rail, drawer, panel links, lightbox controls; Esc closes drawer/lightbox.

## Working rules for the run
- Create and switch to branch `feat/presentation-polish` from `master` before the first edit.
- Commit after each task with a Conventional Commit message (e.g. `feat(site): follow PDF index order`). No AI attribution, no Co-Authored-By. Never push.
- Stage only files you changed for the task (`sitio/**`, `contenido/observaciones.md`, this document). Do NOT stage or modify the untracked `modelo/`, the PDF, `HANDOFF.md`, `.atl/`, other `odd/` docs.
- No new npm dependencies, no build step changes, no CDN changes.
- If a sheet's text cannot be extracted or the mapping of a sheet to an index item is ambiguous, keep the existing text for that section, add the doubt to `contenido/observaciones.md`, and continue.
- After each task update the Status/Commit columns above and append a Log line.

## Log
L1 (2026-12-01, user, verbatim): "Hola, puedes analizar por mejoras de UI UX para hacer que el sitio se vea mejor para presentar el proyecto, ademas analizar la informacion del proyecto segun la diapositiva para irlo mostrando a como lo tenemos?"
L2 (2026-12-01, user, verbatim): "quiero que generes un plan detallado con todas las mejoras y analisis que te pedi, y no se si puedas pedirle mediante codex cli que aplique esas mejoras a las 3:03 am, es que a esa hora re renueva mi limite de 5 horas"
L3 (2026-12-01): Analysis done by Claude Code: read HANDOFF.md, estructura.md, site sources, PDF index (page 02) and page→key map; headless captures of cover at 1440×900 and 390×844. Plan written; implementation delegated to Codex CLI.
L4 (2026-12-01, user, verbatim): "osea el contenido ordenado como en la diapositiva si esta bien, pero en la parte de la portada no me agrada, quiero que directamente sea el proyecto lo que tenga protagonismoy asi" → S1 order kept; S10 rewritten (3D hero, credits moved to a "Créditos" section); S7 dividers no longer cover the model; S11 PRE-00 data moved to `localizacion`.
L5 (2026-12-01): T1 94501a1 — Grouped 50 states; exported missing sheets and removed the maximum-dwellings line from 86 web copies with user consent. Node checks passed.
L6 (2026-12-01): T2 289e32d — Replaced editorial copy, transcribed prototype tables, separated discrepancies into team notes. Sheet asset checks and prohibited-copy scan passed.
L7 (2026-12-01): T4 4b5b13f — Edge passed gallery keyboard navigation, counter, zoom toggle, Escape, focus restoration and drawer checks.
L8 (2026-12-01): T3 b3a7ae3 — Added six overview dividers, six numbered drawer groups, labeled rail, quick links and dynamic folio. Node and Edge navigation checks passed.
L9 (2026-12-01): T5 fc1590a — Centered the cover camera, moved team credits before free exploration, added source stat tiles and verdict badges. Node checks and 12 Edge screenshots passed.
L10 (2026-12-01): T6 15b7ff1 — Added presentation keys, loader progress and mobile bottom sheets. Edge checked 1440×900, 390×844 and 360×740, with no page overflow in sampled states; Node passed.
L11 (2026-12-01): T7 d1d16a5 — Verified 57 states and the full page/key map, 37 unchanged scene states, 86 masked JPGs, 12 final Edge screenshots in TEMP, keyboard/fullscreen/lightbox, GLB progress/failure and mobile panel bounds. Documented controls; fixed footer overlap at 390 px.
L12 (2026-12-01, user, verbatim): "si" — approved hiding the complete maximum-dwellings line in the web copies, both in the gallery and at the full-size link; the source PDF remains unchanged.
L13 (2026-12-01): Delivery is local only. Native assessments through T7: medium, under budget, no review due. No dependencies added; nothing pushed.
