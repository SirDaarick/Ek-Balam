import assert from "node:assert/strict";
import {readFile,stat} from "node:fs/promises";
const here=file=>new URL(file,import.meta.url);
const sections=JSON.parse((await readFile(here("sections.json"),"utf8")).replace(/^\uFEFF/,""));
const glb=await readFile(here("../modelo/maqueta.glb"));
const model=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const names=new Set(model.nodes.map(n=>n.name));
assert.equal(sections.length,60);
assert.equal(new Set(sections.map(s=>s.id)).size,sections.length);
assert.deepEqual(sections.find(s=>s.id==="localizacion").images.filter(i=>i.src.startsWith("mapas/")).map(i=>i.src),["cdmx","coyoacan","culhuacan","predio"].map(name=>"mapas/"+name+".svg"));
const [districtMap,parcelMap]=await Promise.all(["culhuacan","predio"].map(id=>readFile(here("mapas/"+id+".svg"),"utf8")));
const svgPath=(svg,id)=>svg.match(new RegExp('<path id="'+id+'" d="([^"]+)"'))?.[1];
for(const id of ["site-boundary","registered-streets"]){
 const path=svgPath(districtMap,id);
 assert.ok(path,id+" missing from district map");assert.equal(path,svgPath(parcelMap,id),id+" must align across the zoom");
}
assert.equal(svgPath(districtMap,"registered-streets").split("M").length-1,1360);
const survey=JSON.parse(await readFile(here("../contenido/terreno.json"),"utf8")).verticesLocalXY;
const parcel=svgPath(parcelMap,"site-boundary").slice(1,-1).split(" ").map(pair=>pair.split(",").map(Number));
assert.equal(parcel.length,6);
for(let i=0;i<6;i++){
 const dx=survey[i][0]-survey[0][0],dy=survey[i][1]-survey[0][1];
 assert.ok(Math.hypot(parcel[i][0]-parcel[0][0]-dx,parcel[i][1]-parcel[0][1]+dy)<.025,"vertex "+i+" differs from the CAD outline");
}
const terrainStudy=sections.find(s=>s.id==="poligonal");
assert.deepEqual(terrainStudy.profiles.map(p=>[p.node,p.length]),[["corte_A",104.93],["corte_B",117.68]]);
for(const p of terrainStudy.profiles){
 assert.ok(names.has(p.node));assert.equal(p.points[0][0],0);assert.equal(p.points.at(-1)[0],p.length);
 assert.ok(p.points.every(([distance,height],i)=>Number.isFinite(height)&&(!i||distance>p.points[i-1][0])));
}
const contours=model.nodes.find(n=>n.name==="curvas_nivel");
const relief=model.nodes.find(n=>n.name==="estudio_relieve");
for(const key of ["superficie_interpolada","margen_sin_cota","base_del_relieve","curvas_nivel","corte_A","corte_B"]){
 assert.ok(relief.children.some(i=>model.nodes[i].name===key),key+" must follow the relief vertical scale");
}
function elevationRange(node){
 const prim=model.meshes[node.mesh].primitives[0],pos=model.accessors[prim.attributes.POSITION];
 return [pos.min[1],pos.max[1]];
}
assert.deepEqual(elevationRange(model.nodes.find(n=>n.name==="superficie_interpolada")),[-5,0]);
for(const i of contours.children){
 const node=model.nodes[i], h=node.extras.relative_elevation_m;
 assert.ok(elevationRange(node).every(y=>Math.abs(y-h)<.07),node.name+" must lie at its documented height");
}
assert.deepEqual(contours.children.map(i=>model.nodes[i].extras.relative_elevation_m).sort((a,b)=>a-b),[-5,-4,-3,-2,-1,0]);
assert.deepEqual(sections.find(s=>s.id==="centroide").layers.map(l=>l.node),["trazos_reguladores","reticula"]);
// S5: the five PRE-03 risk maps, their symbology and the 500 m radius note.
const risk=sections.find(s=>s.id==="riesgo");
assert.equal(risk.side,"right");
assert.deepEqual(risk.layers.map(l=>l.label),["RIESGO POR SISMOS","RIESGO POR HUNDIMIENTOS","RIESGO POR LLUVIAS EXTREMAS","VULNERABILIDAD FÍSICA","VULNERABILIDAD SOCIAL"]);
for(const l of risk.layers){assert.match(l.map,/^riesgos\/[a-z-]+\.webp$/);assert.ok((await stat(here(l.map))).size>1000,l.map);}
assert.deepEqual(risk.legend.map(([label])=>label),["RIESGO NULO","RIESGO MUY BAJO","RIESGO BAJO","RIESGO MODERADO","RIESGO ALTO"]);
assert.deepEqual(risk.notes,["Radio: 500 m","Terreno ubicado en zonas TIPO II y III"]);
assert.ok(risk.mapRadius>500);
// S11: grey permeable and green garden zones, in plot metres, only in the free-area state.
assert.deepEqual(sections.filter(s=>s.zones).map(s=>s.id),["absorcion"]);
const zones=sections.find(s=>s.id==="absorcion").zones;
assert.deepEqual(zones.map(z=>[z.label,z.color]),[["Permeable 30%","#8d949b"],["Jardín 70%","#5e9a4f"]]);
for(const z of zones)for(const p of [z.pin,...z.areas.flat()])assert.ok(p[0]>=0&&p[0]<=143.1&&p[1]>=0&&p[1]<=104.7,z.label+" point outside the plot");
// S7: PRE-04 infrastructure symbology on the right, with "Todos" first and points in plot metres.
assert.deepEqual(sections.filter(s=>s.layers?.some(l=>l.points)).map(s=>s.id),["infraestructura"]);
const infra=sections.find(s=>s.id==="infraestructura");
assert.equal(infra.side,"right");
assert.deepEqual(infra.layers.map(l=>l.label),["Todos","ALUMBRADO PUBLICO","ALCANTARILLADO","VIALIDAD DOBLE SENTIDO","VIALIDAD UN SOLO SENTIDO","TOMA DE AGUA","TOMA DE LUZ"]);
// PRE-04 marks no one-way street next to the plot, so that category is listed without points.
assert.deepEqual(infra.layers.slice(1).map(l=>l.points.length),[34,22,10,0,3,6]);
for(const l of infra.layers.slice(1)){
 assert.match(l.color,/^#[0-9a-f]{6}$/);
 for(const p of l.points)assert.ok(p.length===2&&p.every(Number.isFinite)&&p.every(v=>Math.abs(v)<200),l.label+" point");
}
// S3: the concept bubble and the terrain trace share one closed outline of the UAM logo.
const concept=sections.find(s=>s.id==="concepto");
assert.match(concept.logo,/^(M[\d. ]+Z)+$/);
assert.deepEqual(concept.concept.map(b=>[b.title,b.items.length]),[["Diseño",1],["Funcionalidad",4],["Simbolismo",4]]);
assert.equal(sections.filter(s=>s.effect==="trace").map(s=>s.id).join(),"trazo");
// S8: PRE-05 photos as 3D bubbles in plot metres, only in "imagen-urbana", with UAM Xochimilco as the HITOS landmark.
assert.deepEqual(sections.filter(s=>s.photos).map(s=>s.id),["imagen-urbana"]);
const urban=sections.find(s=>s.id==="imagen-urbana");
assert.equal(urban.label,"Imagen urbana");
assert.deepEqual([...new Set(urban.photos.map(p=>p.label))],["NODOS","SENDAS","TRANSPORTE","BORDES","CALLES PRINCIPALES","UAM XOCHIMILCO"]);
assert.deepEqual(urban.photos.filter(p=>p.note).map(p=>[p.label,p.category,p.note]),[["UAM XOCHIMILCO","HITOS","5 minutos caminando"]]);
for(const p of urban.photos){
 assert.match(p.src,/^imagen-urbana\/[a-z0-9-]+\.webp$/);assert.ok((await stat(here(p.src))).size>1000,p.src);assert.ok(p.alt,p.src);
 assert.ok(p.at.length===2&&p.at.every(v=>Number.isFinite(v)&&Math.abs(v)<1000),p.src+" position");
}
// S1: dwelling types from PRE-12-A in a bottom carousel, each framing its own model node.
assert.deepEqual(sections.filter(s=>s.carousel).map(s=>s.id),["flora-fauna","tipos-vivienda"]);
assert.deepEqual(sections.find(s=>s.id==="tipos-vivienda").carousel.map(c=>[c.label,c.node]),[["Viviendas tipo A","zona_vivienda_A"],["Viviendas tipo B","zona_vivienda_B"],["Viviendas tipo C","zona_vivienda_C"],["Cubículos en azotea","azotea"]]);
for(const s of sections.filter(s=>s.carousel))for(const c of s.carousel){
 assert.match(c.src,/^[a-z-]+\/[a-z0-9-]+\.webp$/);assert.ok((await stat(here(c.src))).size>1000,c.src);assert.ok(c.label&&c.alt,c.src);
 // Fauna groups are built in the viewer at their habitat, so only GLB nodes are checked against the model.
 if(c.node && !c.habitat)assert.ok(names.has(c.node),c.src+": "+c.node);
 for(const key of [...(c.isolate??[]),...(c.show??[])])assert.ok(names.has(key),c.src+": "+key);
 for(const v of [c.camera,c.target].filter(Boolean))assert.ok(v.length===3&&v.every(Number.isFinite),c.src+" pose");
}
// S9: PRE-06 flora as code-built groups of four trees off the roadway (GLB trees hidden), and the five animals in a canal patch.
const flora=sections.find(s=>s.id==="flora-fauna");
assert.deepEqual(sections.filter(s=>s.flora).map(s=>s.id),["flora-fauna"]);
assert.ok(flora.hide.includes("arboles")&&!flora.isolate.includes("arboles"),"GLB trees stay hidden in flora-fauna");
assert.deepEqual(flora.flora.map(f=>[f.name,f.scientific]),[["Ahuehuete","Taxodium mucronatum"],["Cedro Blanco","Cupressus lusitanica"],["Tepozán","Buddleja cordata"],["Encino","Quercus spp."],["Fresno Blanco","Fraxinus uhdei"]]);
assert.deepEqual(flora.flora.map(f=>f.height),["30 a 40 m","15 a 30 m","5 a 10 m","10 a 20 m","15 a 25 m"]);
assert.equal(new Set(flora.flora.map(f=>f.color)).size,5,"one color per species");
for(const f of flora.flora){
 for(const key of ["node","crown","foliage","root","rootDepth","sun","notes"])assert.ok(f[key],f.name+" "+key);
 assert.match(f.color,/^#[0-9a-f]{6}$/);assert.ok(f.groups.length>=1,f.name+" groups");
 for(const g of f.groups){assert.ok(g.at.length===2&&g.at.every(Number.isFinite),f.name+" group");assert.ok([undefined,"east","south"].includes(g.row),f.name+" row");}
}
assert.deepEqual(flora.carousel.map(c=>[c.label,c.node]),[["Ajolote de Xochimilco","fauna-ajolote"],["Rana de Moctezuma","fauna-rana"],["Acocil de Moctezuma","fauna-acocil"],["Pato mexicano","fauna-pato"],["Garza blanca","fauna-garza"]]);
assert.deepEqual(flora.carousel.map(c=>c.label),flora.table.rows.map(r=>r[0]),"carousel follows the fauna table");
for(const c of flora.carousel)assert.ok(c.habitat.length===2&&c.habitat.every(Number.isFinite),c.label+" habitat");
assert.ok(flora.water.length>=3&&flora.water.flat().every(Number.isFinite));
for(const s of sections){
 for(const v of [s.camera,s.target])assert.ok(v?.length===3&&v.every(Number.isFinite),s.id+" missing pose");
 assert.ok(["left","right"].includes(s.side),s.id+" missing panel placement");
 for(const key of [...s.hide,...s.isolate,...s.show,...(s.focus?[s.focus]:[])])assert.ok(names.has(key),s.id+": "+key);
 for(const im of s.images||[]){if(im.src.startsWith("mapas/")){
   assert.equal(s.id,"localizacion");
   assert.match(im.src,/^mapas\/(cdmx|coyoacan|culhuacan|predio)\.svg$/);
   const svg=await readFile(here(im.src),"utf8");
   assert.match(svg,/<g id="map"/);assert.match(svg,/<path /);assert.doesNotMatch(svg,/<image\b|data:image/i);assert.ok(im.alt);continue;
  }assert.match(im.src,/^laminas\/(page-\d+|concepto)\.jpg$/);assert.ok(im.alt);assert.ok((await stat(here(im.src))).size>1000);}
}
const order=["I","II","III","IV","V","VI"];
assert.deepEqual([...new Set(sections.map(s=>s.section).filter(Boolean))],order);
assert.equal(sections[0].id,"portada");assert.equal(sections.at(-1).id,"recorrido-libre");
for(const s of sections){
 assert.ok(Object.hasOwn(s,"section") && Number.isInteger(s.item),s.id);
 if(!s.section || s.divider)continue;
 assert.ok(s.item>0 && s.label,s.id);
 assert.equal(s.key,s.images[0].key,s.id+" first sheet key");
}
// Page 02 is the navigation contract; repeated states share an index item.
const expectedGroups=[
 ["localizacion","terreno reticula centroide","concepto trazo","analisis-sitio","poligonal","riesgo","infraestructura","imagen-urbana","flora-fauna","cos-cus alturas absorcion instalaciones-azotea numero-viviendas accesibilidad incendio circulacion-vertical","programa","volumetria"],
 ["usuario","radio-influencia","perfil-estudiantil","oferta-analoga","viabilidad","pro-forma"],
 ["anexo","mobiliario","vm-houses"],
 ["fichas-normativas","propiedad","condominio","emplazamiento","espacios","dimensiones","inclusion"],
 ["prototipo-1","prototipo-2","prototipo-3","prototipo-4","prototipo-5 prototipo-6 prototipo-7","","","prototipo-8"],
 ["contexto-urbano","zonificacion jardin","niveles","tipos-vivienda"]
];
const expectedIds=["portada"];
for(const [i,items] of expectedGroups.entries()){
 const section=order[i],divider="seccion-"+section.toLowerCase();
 assert.ok(sections.find(s=>s.id===divider && s.divider && s.section===section));
 expectedIds.push(divider);
 for(const [n,item] of items.entries())for(const id of item.split(" ").filter(Boolean)){
  const state=sections.find(s=>s.id===id);
  assert.ok(state && state.section===section && state.item===n+1,id+" index item");
  expectedIds.push(id);
 }
}
assert.deepEqual(sections.map(s=>s.id),[...expectedIds,"creditos","recorrido-libre"]);
const firstKeys=["PRE-00","PRE-01","PRE-02A","PRE-02B","PRE-03","PRE-04","PRE-05","PRE-06","PRE-07","PRE-07-A","PRE-07-B","PRE-07-C","PRE-07","PRE-07","PRE-07-F","PRE-07-G","PRE-07-H","PRE-08","PRE-09","PRE-10","PRE-11","PRE-11-A","PRE-12","","PRE-13","PRE-13-A","PRE-14"];
const pageKeys=new Map(firstKeys.map((key,i)=>[i+3,key]));
for(const [first,last,start] of [[31,41,15],[43,52,26],[54,75,36],[78,92,58]]){
 for(let page=first;page<=last;page++)pageKeys.set(page,"PRE-"+String(start+page-first).padStart(2,"0"));
}
pageKeys.set(76,"PRE-57");for(let page=94;page<=97;page++)pageKeys.set(page,"");
const used=new Set();
for(const s of sections){
 for(const im of s.images.filter(im=>im.src.endsWith(".jpg"))){
  const page=Number(im.src.match(/page-(\d+)\.jpg$/)?.[1]);
  assert.ok(pageKeys.has(page),im.src);assert.equal(im.key,pageKeys.get(page),im.src);
  if(im.key)assert.ok(im.alt.startsWith(im.key+" · "),im.src+" caption");
  used.add(page);
 }
}
assert.equal(used.size,pageKeys.size,"missing sheet");
assert.doesNotMatch(JSON.stringify(sections),/409|requiere revisión|por verificar|parece calculado|no sustituye|no acredita|no representa|aproximad|por confirmar/i);
assert.ok(sections.some(s=>s.text.includes("98 viviendas (provisional)")));
console.log(`Verified ${sections.length} states, six sections, camera targets, GLB references and sheet assets.`);
