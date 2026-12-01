import assert from "node:assert/strict";
import {readFile,stat} from "node:fs/promises";
const here=file=>new URL(file,import.meta.url);
const sections=JSON.parse((await readFile(here("sections.json"),"utf8")).replace(/^\uFEFF/,""));
const glb=await readFile(here("../modelo/maqueta.glb"));
const model=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const names=new Set(model.nodes.map(n=>n.name));
assert.equal(sections.length,57);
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
assert.deepEqual(sections.find(s=>s.id==="reticula").layers.map(l=>l.node),["reticula","trazos_reguladores"]);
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
assert.doesNotMatch(JSON.stringify(sections),/409|requiere revisión|por verificar|parece calculado|no sustituye|no acredita|no representa|aproximad|por confirmar/i);
assert.ok(sections.some(s=>s.text.includes("98 viviendas (provisional)")));
console.log(`Verified ${sections.length} states, six sections, camera targets, GLB references and sheet assets.`);
