import assert from "node:assert/strict";
import {readFile,stat} from "node:fs/promises";
import {extendRim,riskLevel} from "./ground.js";
import {street,parking,ramps,grass,tables} from "./pavement.js";
import {isWall,courses,block} from "./blokey.js";
import {floors as zoning,zoneColors} from "./zoning.js";
import {applyPose,flyTo,heightOver,poseOf,stepFlight} from "./camera.js";
const here=file=>new URL(file,import.meta.url);
const sections=JSON.parse((await readFile(here("sections.json"),"utf8")).replace(/^\uFEFF/,""));
const glb=await readFile(here("../modelo/maqueta.glb"));
const model=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const names=new Set(model.nodes.flatMap(n=>[n.name,...(n.extras?.tags??[])]));
// The ground outside the plot keeps the rim height: it never climbs back to zero beyond the low east edge.
{
 const rim=[[-75.8,-1.5,-49.4],[3.1,-3,-49.4],[67.2,-5,-49.4],[66.7,-5,28.1],[66.6,-4.2,55.2],[16.4,-1,55.2],[-51.7,0,55.2],[-51.6,0,26],[-51.4,-.9,1.2],[-55.5,-1,1.2],[-75.8,-1.2,1.2]];
 const area=t=>t.reduce((sum,{p},i)=>sum+(p[0]*t[(i+1)%3].p[2]-p[2]*t[(i+1)%3].p[0])/2,0);
 const ground=extendRim(rim,[0,10,300]), points=ground.flat();
 assert.ok(ground.every(t=>Math.abs(area(t))>1e-6),"ground triangles must not collapse");
 assert.ok(points.every(({p})=>p[1]>=-5&&p[1]<=0));
 assert.ok(points.filter(({p})=>p[0]>67.3&&p[2]>-49&&p[2]<28).every(({p})=>p[1]===-5),"east of the plot stays at -5 m");
 for(const p of rim)assert.ok(points.some(q=>q.distance===0&&q.p.every((v,k)=>v===p[k])),"the ground must meet every rim point");
 // Triangles tile the outside exactly once: their areas add up to the outer outline minus the plot.
 const shoelace=o=>Math.abs(o.reduce((sum,p,i)=>sum+(p[0]*o[(i+1)%o.length][2]-p[2]*o[(i+1)%o.length][0])/2,0));
 const outer=ground.filter(t=>t[0].distance===10&&t[1].distance===10).map(t=>t[2].p);
 assert.ok(Math.abs(ground.reduce((sum,t)=>sum+Math.abs(area(t)),0)+shoelace(rim)-shoelace(outer))<.01,"the ground must not overlap or leave gaps");
}
// Camera flights land on the planned view, turn the short way, and a redirect mid-flight never jumps or stops the camera.
{
 const v=(x,y,z)=>({x,y,z,set(a,b,c){Object.assign(this,{x:a,y:b,z:c});}}), still=()=>({x:0,y:0,zoom:1});
 const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
 const from=poseOf(v(-5,40,-60),v(0,0,0),still()), end=v(45,17,-70), aim=v(30,0,4), goal=poseOf(end,aim,{x:.2,y:0,zoom:.8});
 let flight=flyTo(goal,from);assert.ok(Math.abs(flight.goal[4]-from[4])<=Math.PI);
 const at=v(0,0,0), look=v(0,0,0), lens=still();
 for(let i=0;i<30;i++)stepFlight(flight,1/60);
 const before=[...flight.at], speed=[...flight.speed];assert.ok(Math.hypot(...speed)>.1);
 flight=flyTo(from,before,flight);assert.deepEqual(flight.at,before);assert.deepEqual(flight.speed,speed);
 flight=flyTo(goal,before,flight);let frames=0;while(stepFlight(flight,1/60))assert.ok(++frames<240,"the flight must land within four seconds");
 applyPose(flight.at,at,look,lens);assert.ok(gap(at,end)<.5&&gap(look,aim)<.5&&Math.abs(lens.zoom-.8)<.01);
}
// A flight clears the roof over the building and is free again at its reach.
assert.equal(heightOver(18,0,10),18);assert.equal(heightOver(18,10,10),0);assert.equal(heightOver(18,40,10),0);assert.ok(heightOver(18,3,10)>heightOver(18,6,10));
// At the terrain camera distance, the reserve and the parcel must not share a depth bin.
const viewer=await readFile(here("viewer.js"),"utf8");
const logarithmic=/new THREE\.WebGLRenderer\(\{[^}]*logarithmicDepthBuffer:\s*true/.test(viewer);
const distance=Math.hypot(...sections.find(s=>s.id==="terreno").camera);
const reserve=model.nodes.find(n=>n.name==="jardin_Reserve");
const gap=model.accessors[model.meshes[reserve.mesh].primitives[0].attributes.POSITION].min[1];
const positions=model.accessors.filter(a=>a.type==="VEC3" && a.min && a.max);
const span=Math.hypot(...[0,1,2].map(i=>Math.max(...positions.map(a=>a.max[i]))-Math.min(...positions.map(a=>a.min[i]))));
const near=Math.max(.05,span/7000), far=Math.max(1600,span*8);
const depthStep=(logarithmic ? (distance+1)*Math.log(far+1) : distance**2*(1/near-1/far))/2**24;
assert.ok(depthStep<gap/2,"Ground and building reserve lose depth separation");
if(logarithmic)for(const chunk of ["pars_vertex","vertex","pars_fragment","fragment"])
 assert.ok(viewer.includes("#include <logdepthbuf_"+chunk+">"),"Wind must use the scene depth convention");
assert.equal(sections.length,58);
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
const gardenStep=sections.findIndex(s=>s.id==="jardin-final");
assert.ok(gardenStep>0);
for(const [index,s] of sections.entries()){
 // Client round 3: the building and its site stay through both titles and leave when the location is explained.
 const study=index>1 && index<gardenStep || s.id==="riesgo"; // the risk color of the plot needs the bare ground
 for(const layer of ["jardin","estacionamiento"])assert.equal(s.hide.includes(layer),study,s.id+": "+layer);
 assert.ok(!s.hide.includes("estudio_relieve"),s.id+": terrain");
 assert.equal(Boolean(s.profiles),s.id==="poligonal",s.id+": contour study");
 // Once the concept story raises the building, no later section takes it away.
 assert.equal(s.hide.includes("edificio"),index>1 && index<=gardenStep,s.id+": building");
 if(index>gardenStep)assert.ok(!s.hide.some(n=>/^(nivel_|azotea|nucleo|elevadores|muros_)/.test(n)),s.id+": whole building");
}
const relief=model.nodes.find(n=>n.name==="estudio_relieve");
const surface=model.nodes.find(n=>n.name==="superficie_interpolada");
const elevations=model.accessors[model.meshes[surface.mesh].primitives[0].attributes.POSITION];
assert.deepEqual([elevations.min[1],elevations.max[1]],[-5,0]);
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
// Client round 3: colors sampled from the five maps, including the washed-out orange of the rain map, fall on their legend level.
for(const [hex,level] of [["7daf69",0],["b9cd69",1],["b8c68f",1],["ffff69",2],["ebeb73",2],["fff57d",2],["f5c355",3],["f5d77d",3],["f5e19b",3],["ffe1af",3],["fa8c6a",4],["e1e1b9",-1],["f5f5d7",-1],["ffffff",-1],["ffebcd",-1],["aad3df",-1]])
 assert.equal(riskLevel(...[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))),level,"risk level of #"+hex);
assert.deepEqual([riskLevel(0xff,0xd2,0xa0,.45),riskLevel(0xf5,0xc3,0x55,.45)],[-1,3],"a pale orange avenue is not a risk level on the strong maps");
assert.match(viewer,/fromBufferAttribute\(parcelRisk,0\)\.getHex\(\)/,"each map needs its own plot color in the material cache");
// Regulation zones: every one paints ground, model pieces or routes, or explains a piece drawn by its own name.
assert.deepEqual(sections.filter(s=>s.zones).map(s=>s.id),["cos-cus","alturas","absorcion","instalaciones-azotea","incendio","circulacion-vertical"]);
for(const s of sections.filter(s=>s.zones))for(const z of s.zones){
 assert.match(z.color,/^#[0-9a-f]{6}$/);assert.ok([undefined,"free","grass","plot"].includes(z.ground),z.label);
 for(const part of z.parts ?? [])assert.ok(names.has(part)&&!s.hide.includes(part),s.id+" zone needs a visible "+part);
}
// The lawn outlines run under the parking, so the garden color needs the lid over the pavement.
assert.match(viewer,/groundShapes\(\[\.\.\.parking\.road,\.\.\.parking\.walk\]/);
const zones=sections.find(s=>s.id==="absorcion").zones;
assert.deepEqual(zones.map(z=>[z.label,z.color]),[["Permeable 30%","#8d949b"],["Jardín 70%","#5e9a4f"]]);
for(const z of zones)for(const p of [z.pin])assert.ok(p[0]>=0&&p[0]<=143.1&&p[1]>=0&&p[1]<=104.7,z.label+" point outside the plot");
// S7: PRE-04 infrastructure symbology on the right, with "Todos" first and points in plot metres.
assert.deepEqual(sections.filter(s=>s.layers?.some(l=>l.points)).map(s=>s.id),["infraestructura"]);
const infra=sections.find(s=>s.id==="infraestructura");
assert.equal(infra.side,"right");
assert.deepEqual(infra.layers.map(l=>l.label),["Todos","ALUMBRADO PUBLICO","ALCANTARILLADO","VIALIDAD DOBLE SENTIDO","VIALIDAD UN SOLO SENTIDO","TOMA DE AGUA","TOMA DE LUZ"]);
// PRE-04 marks no one-way street next to the plot, so that category is listed without points.
assert.deepEqual(infra.layers.slice(1).map(l=>l.points.length),[34,22,10,0,3,6]);
for(const l of infra.layers.slice(1)){
 assert.match(l.color,/^#[0-9a-f]{6}$/);
 // [a, b, heading]: heading in degrees in the plot frame (0 east, 90 south), toward the roadway.
 for(const p of l.points)assert.ok(p.length===3&&p.every(Number.isFinite)&&p.every(v=>Math.abs(v)<360),l.label+" point");
}
// S3: the concept bubble and the terrain trace share one closed outline of the UAM logo.
const concept=sections.find(s=>s.id==="concepto");
assert.match(concept.logo,/^(M[\d. ]+Z)+$/);
assert.deepEqual(concept.concept.map(b=>[b.title,b.items.length]),[["Diseño",1],["Funcionalidad",4],["Simbolismo",4]]);
// Client round 3: the logo draws itself on the ground in the concept, stays drawn in "trazo" and only changes in the next step.
assert.deepEqual(sections.filter(s=>s.effect==="trace").map(s=>[s.id,Boolean(s.drawn)]),[["concepto",false],["trazo",true]]);
assert.deepEqual(sections.filter(s=>s.draws).map(s=>[s.id,s.draws]),[["reticula",["reticula"]],["centroide",["trazos_reguladores","reticula"]]]);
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
assert.deepEqual(sections.filter(s=>s.carousel).map(s=>s.id),["flora-fauna","tipos-vivienda","renders"]);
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
 assert.match(f.color,/^#[0-9a-f]{6}$/);assert.equal(f.groups.filter(g=>g.focus).length,1,f.name+" sample group");
 for(const g of f.groups){assert.ok(g.at.length===2&&g.at.every(Number.isFinite),f.name+" group");assert.ok([undefined,"east","south"].includes(g.row),f.name+" row");}
}
assert.deepEqual(flora.carousel.map(c=>[c.label,c.node]),[["Ajolote de Xochimilco","fauna-ajolote"],["Rana de Moctezuma","fauna-rana"],["Acocil de Moctezuma","fauna-acocil"],["Pato mexicano","fauna-pato"],["Garza blanca","fauna-garza"]]);
assert.deepEqual(flora.carousel.map(c=>c.label),flora.table.rows.map(r=>r[0]),"carousel follows the fauna table");
for(const c of flora.carousel)assert.ok(c.habitat.length===2&&c.habitat.every(Number.isFinite),c.label+" habitat");
assert.match(viewer,/setFromObject\(named\.get\(name\)\)/,"the camera must find the animals, which are built outside the model");
assert.ok(flora.water.length>=3&&flora.water.flat().every(Number.isFinite));
// S7/S9 placement against the registered CAD streets (same linework as the GLB "calles"), in plot metres.
// The street outlines are rasterized at 0.25 m; the roadway is the open area flooded from the street north of the plot,
// minus strips narrower than 4 m (sidewalks between curb and property line and lot alleys, which the CAD leaves open at their ends).
const streets=(()=>{
 const [x0,y0]=parcel[0], A0=-110, B0=-100, W=1400, H=1160, c=.25, cell=(a,b)=>Math.floor((b-B0)/c)*W+Math.floor((a-A0)/c);
 const line=new Uint8Array(W*H);
 for(const stroke of svgPath(parcelMap,"registered-streets").split("M").filter(Boolean)){
  const [[a1,b1],[a2,b2]]=stroke.trim().split(/\s+/).map(p=>p.split(",").map(Number)).map(([x,y])=>[x-x0,y-y0]);
  const n=Math.ceil(Math.hypot(a2-a1,b2-b1)/.05)+1;
  for(let i=0;i<=n;i++)line[cell(a1+(a2-a1)*i/n,b1+(b2-b1)*i/n)]=1;
 }
 // The CAD leaves out the east curb of Candelaria Pérez; it comes from the client's street plan.
 for(let b=B0;b<B0+H*c;b+=.05)line[cell(160.6-(b+95)*1.5/256,b)]=1;
 const flood=new Uint8Array(W*H), stack=[cell(60,-8)];
 while(stack.length){
  const i=stack.pop();if(line[i]||flood[i])continue;flood[i]=1;const x=i%W;
  if(x>0)stack.push(i-1);if(x<W-1)stack.push(i+1);if(i>=W)stack.push(i-W);if(i<W*(H-1))stack.push(i+W);
 }
 // Two-pass 8-neighbour chamfer distance (metres) to the cells where inSet is true.
 const distance=inSet=>{
  const d=new Float32Array(W*H);for(let i=0;i<W*H;i++)d[i]=inSet(i)?0:1e9;
  const step=(i,j,w)=>{if(d[j]+w<d[i])d[i]=d[j]+w;}, s=c, t=c*Math.SQRT2;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(x>0)step(i,i-1,s);if(y>0){step(i,i-W,s);if(x>0)step(i,i-W-1,t);if(x<W-1)step(i,i-W+1,t);}}
  for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){const i=y*W+x;if(x<W-1)step(i,i+1,s);if(y<H-1){step(i,i+W,s);if(x<W-1)step(i,i+W+1,t);if(x>0)step(i,i+W-1,t);}}
  return d;
 };
 const inner=distance(i=>!flood[i]), core=distance(i=>inner[i]>2);
 const road=new Uint8Array(W*H);for(let i=0;i<W*H;i++)road[i]=flood[i]&&core[i]<=2;
 const toRoad=distance(i=>road[i]), toCurb=distance(i=>!road[i]);
 const inPlot=(a,b)=>{let inside=false;for(let i=0,j=5;i<6;j=i++){const [ai,bi]=parcel[i].map((v,k)=>v-[x0,y0][k]),[aj,bj]=parcel[j].map((v,k)=>v-[x0,y0][k]);if((bi>b)!==(bj>b)&&a<(aj-ai)*(b-bi)/(bj-bi)+ai)inside=!inside;}return inside;};
 return {road:(a,b)=>road[cell(a,b)]===1,toRoad:(a,b)=>toRoad[cell(a,b)],toCurb:(a,b)=>toCurb[cell(a,b)],inPlot};
})();
assert.ok(streets.road(60,-8)&&streets.road(158,50)&&!streets.road(161,50)&&!streets.road(176.5,50)&&!streets.road(144.3,50)&&!streets.road(20,-15.4),"street model: roadway, green area, east and north sidewalks");
// The drawn pavement: lanes and bays are roadway, curbs and sidewalks never overlap them, and each curb ramp joins both levels.
const paved=(areas,x,z)=>areas.some(rings=>rings.reduce((inside,ring)=>inside!==ring.reduce((odd,[ax,az],i)=>{
 const [bx,bz]=ring.at(i-1);return (az>z)!==(bz>z)&&x<(bx-ax)*(z-az)/(bz-az)+ax?!odd:odd;
},false),false));
const sheet=(x,y)=>[(2118.08-x)/13.5-75.81842,(1501.76-y)/13.5-49.41611];
for(const [x,y] of [[280,300],[355,180],[222,140],[280,1200],[222,1080],[1900,1200],[1790,1150],[1990,1300]])
 assert.ok(paved(parking.road,...sheet(x,y))&&!paved(parking.walk,...sheet(x,y)),"parking roadway at "+[x,y]);
for(const [x,y] of [[404,300],[215,700],[315,700],[370,555],[1755,900],[2050,1150]])
 assert.ok(paved(parking.walk,...sheet(x,y))&&!paved(parking.road,...sheet(x,y)),"parking sidewalk at "+[x,y]);
assert.equal(ramps.filter(r=>r.some(p=>p[2]===.05)&&r.some(p=>p[2]===.19)).length,6);
const roadway=(a,b)=>paved(street.road,a+parcel[0][0],b+parcel[0][1]), walkway=(a,b)=>[street.walk,street.curb].some(areas=>paved(areas,a+parcel[0][0],b+parcel[0][1]));
for(const l of infra.layers.slice(1))for(const [a,b] of l.points)
 assert.ok(l.node==="alcantarillado"?roadway(a,b)&&!walkway(a,b):walkway(a,b)&&!roadway(a,b),l.label+" ["+a+", "+b+"] must match the drawn pavement");
// Client round 3: grass out to the plot boundary and between the circles; paths, the court and the buildings are not grass.
const lawn=(a,b)=>paved(grass,a+parcel[0][0],b+parcel[0][1]);
for(const [a,b] of [[100,2],[135,45],[60,102],[28,100],[81,20],[79,60],[78,87],[128,100]])assert.ok(lawn(a,b),"grass at "+[a,b]);
for(const [a,b] of [[62,52],[97,52],[79.4,52.4],[80,2.3],[10,20]])assert.ok(!lawn(a,b),"path or paving at "+[a,b]);
assert.match(viewer,/if\(solar\.visible\)for\(const r of glassParts\)/,"switching the lights off must not touch the next section's materials");
// Client round 3: night lamps stand in the garden or on the parking sidewalks, never in a lane or a building.
const lamps=sections.find(s=>s.id==="analisis-sitio").lamps, buildings=sections.find(s=>s.footprint).footprint;
const inBuilding=(a,b)=>buildings.some(ring=>paved([[ring]],a,b));
assert.ok(lamps.filter(([a])=>a>32&&a<127).length>=20&&lamps.filter(([a])=>a<=32||a>=127).length>=8,"lamps in the garden and in the parking");
for(const [a,b] of lamps)assert.ok(streets.inPlot(a,b)&&!inBuilding(a,b)&&!paved(parking.road,a+parcel[0][0],b+parcel[0][1]),"lamp at "+[a,b]);
// Client round 3: evacuation routes leave a building, cross the fence at a pedestrian gate, end on the street and stay out of the west parking.
const escapes=sections.find(s=>s.id==="incendio").zones.flatMap(z=>z.routes ?? []), gates=[[22.65,0],[143,46.3],[143,71.6]];
assert.equal(escapes.length,3);
escapes.forEach((route,r)=>{
 assert.ok(!streets.inPlot(...route.at(-1))&&roadway(...route.at(-1)),"route "+r+" ends on the street");
 let crossed=false;
 for(let i=1;i<route.length;i++)for(let t=0;t<=1;t+=.05){
  const [a,b]=[0,1].map(k=>route[i-1][k]+(route[i][k]-route[i-1][k])*t);
  if(i>2)assert.ok(!inBuilding(a,b),"route "+r+" enters a building at "+[a,b]);
  assert.ok(a>40||!paved(parking.road,a+parcel[0][0],b+parcel[0][1]),"route "+r+" over the west parking at "+[a,b]);
  if(!crossed&&!streets.inPlot(a,b)){crossed=true;assert.ok(Math.hypot(a-gates[r][0],b-gates[r][1])<1.2,"route "+r+" leaves the plot away from its gate at "+[a,b]);}
 }
});
const planted=(a,b)=>paved(street.green,a+parcel[0][0],b+parcel[0][1]);
// The canal stays inside the green area and clear of its trees.
assert.ok(flora.water.every(([a,b])=>planted(a,b)),"canal inside the green area");
// Single trees, at crowns seen on satellite, stand off the roadway, the plot and the canal.
const canalAt=b=>{const [w,,,s]=flora.water;return w[0]+(s[0]-w[0])*(b-w[1])/(s[1]-w[1]);};
for(const f of flora.flora)for(const [a,b,crown] of f.trees){
 assert.ok(crown>=3&&crown<=12&&!roadway(a,b)&&!streets.inPlot(a,b),f.name+" tree at "+[a,b]);
 assert.ok(b>108||a<canalAt(b)-1||a>canalAt(b)+11,f.name+" tree in the canal at "+[a,b]);
}
assert.ok(flora.flora.flatMap(f=>f.trees).length>=120,"tree density");
// Candelaria Pérez is one two-way avenue, 13 to 16 m between curbs, with the green area beyond its east sidewalk.
for(const b of [-60,20,90,150]){
 const width=Array.from({length:1200},(_,i)=>140+i*.05).filter(a=>roadway(a,b)).length*.05;
 assert.ok(width>13&&width<16,"avenue width at b="+b+": "+width.toFixed(1));
}
for(const [a,b] of [[33.5,-50],[60.5,-50],[-29.5,60],[60,106],[60,127]])
 assert.ok(paved(street.path,a+parcel[0][0],b+parcel[0][1])&&!roadway(a,b),"walkway at "+[a,b]);
const sidewalk=([a,b],max)=>!streets.road(a,b)&&!streets.inPlot(a,b)&&streets.toRoad(a,b)<=max;
for(const l of infra.layers.slice(1))for(const [a,b,h] of l.points){
 // All against the drawn pavement (not the older CAD linework), at the spot where the viewer puts each piece.
 const where=l.label+" ["+a+", "+b+"]", into=d=>[a+d*Math.cos(h*Math.PI/180),b+d*Math.sin(h*Math.PI/180)];
 // Drains sit on the roadway against the curb (viewer.js pulls them 1.265 m back); the rest stand on the sidewalk facing the roadway.
 if(l.node==="alcantarillado")assert.ok(roadway(...into(-1.265))&&!roadway(...into(-3)),where+" must be on the roadway at the curb");
 else assert.ok(!streets.inPlot(a,b)&&roadway(...into(2.5)),where+" must be on the sidewalk facing the roadway");
 // Client round 2: traffic direction is painted on the roadway, one arrow per lane (same offsets as viewer.js).
 for(const d of {"doble-sentido":[3,6],"un-sentido":[4.5]}[l.node] ?? [])
  assert.ok(roadway(...into(d)),where+" floor arrow "+d+" m in must be on the roadway");
}
// Client round 2: bus paths (buses only, no drawn routes) run on the roadway, sampled every 2 m.
assert.ok(urban.routes.length>=1&&urban.routes.every(r=>!r.label&&r.buses>=1&&r.path.length>=2),"transport routes");
for(const r of urban.routes)for(let i=1;i<r.path.length;i++){
 const [[a1,b1],[a2,b2]]=[r.path[i-1],r.path[i]],n=Math.ceil(Math.hypot(a2-a1,b2-b1)/2);
 for(let k=0;k<=n;k++)assert.ok(roadway(a1+(a2-a1)*k/n,b1+(b2-b1)*k/n),r.label+" route must stay on the roadway");
}
for(const f of flora.flora)for(const g of f.groups){
 // Same spots as the viewer: a row of four along the curb, or a 2 x 2 cluster inside the green area; shrubs between trees.
 const [a,b]=g.at, spots=g.row?[-10.5,-3.5,3.5,10.5].map(d=>g.row==="east"?[a+d,b]:[a,b+d]):[[-2.8,-6],[2.8,-6],[-2.8,6],[2.8,6]].map(([x,y])=>[a+x,b+y]);
 const pairs=g.row?[[0,1],[1,2],[2,3]]:[[0,1],[2,3],[0,2],[1,3]];
 for(const p of [...spots,...pairs.map(([i,j])=>[(spots[i][0]+spots[j][0])/2,(spots[i][1]+spots[j][1])/2])])
  assert.ok((g.row?sidewalk(p,5):planted(...p))&&streets.toRoad(...p)>=.75,f.name+" tree or shrub at ["+p.map(v=>v.toFixed(1))+"] must be on a sidewalk or the green area, off the roadway");
}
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
const order=["I","II","III","IV","V"];
assert.deepEqual([...new Set(sections.map(s=>s.section).filter(Boolean))],order);
assert.equal(sections[0].id,"portada");assert.equal(sections.at(-1).id,"recorrido-libre");
for(const s of sections){
 assert.ok(Object.hasOwn(s,"section") && Number.isInteger(s.item),s.id);
 if(!s.section || s.divider)continue;
 assert.ok(s.item>0 && s.label,s.id);
 assert.equal(s.key,s.images[0]?.key ?? "",s.id+" first sheet key");
 const cover=s.images.find(im=>im.src.endsWith(".jpg"));if(cover)assert.ok((await stat(here(cover.src.replace("laminas/","miniaturas/").replace(".jpg",".webp")))).size>1000,cover.src+" thumbnail");
}
// Page 02 is the navigation contract; repeated states share an index item.
const expectedGroups=[
 ["localizacion","terreno reticula centroide","concepto trazo trazo-edificio trazo-jardin jardin-final edificio-jardin","analisis-sitio","poligonal","riesgo","infraestructura","imagen-urbana","flora-fauna","cos-cus alturas absorcion instalaciones-azotea numero-viviendas accesibilidad incendio circulacion-vertical","programa","volumetria"],
 ["usuario","viabilidad","pro-forma"],
 ["fichas-normativas","propiedad","condominio","emplazamiento","espacios","dimensiones","inclusion"],
 ["prototipo-1","prototipo-2","prototipo-3","prototipo-4","prototipo-5 prototipo-6 prototipo-7","","","prototipo-8"],
 ["contexto-urbano","zonificacion jardin","niveles","tipos-vivienda","renders"]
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
pageKeys.set(76,"PRE-57");
// Client round 2: PRE-18 (pages 34-39) and the area studies PRE-26 to PRE-35 (pages 43-52) were removed.
for(const page of [34,35,36,37,38,39,43,44,45,46,47,48,49,50,51,52])pageKeys.delete(page);for(let page=94;page<=97;page++)pageKeys.set(page,"");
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
// PRE-25: units times rent give each total, and the shares are of the monthly income.
{
 const rows=sections.find(s=>s.id==="pro-forma").table.rows, n=v=>Number(v.replace(/[$,%]/g,"")), sum=rows.at(-1);
 for(const k of [1,6])assert.equal(rows.slice(0,-1).reduce((t,r)=>t+n(r[k]),0),n(sum[k]));
 for(const r of rows.slice(0,-1)){assert.equal(n(r[1])*n(r[5]),n(r[6]),r[0]);assert.equal(r[7],(100*n(r[6])/n(sum[6])).toFixed(2)+"%",r[0]);}
}
// Each dwelling shows the monthly rent of its type in the PRE-25 table.
{
 const rents=sections.find(s=>s.id==="pro-forma").table.rows.map(r=>r[5]);
 for(const s of sections.filter(s=>/^prototipo-/.test(s.id)))assert.ok(s.list.length&&rents.includes(s.stats[0][0]),s.id+" needs its contents and its PRE-25 rent");
}
assert.ok(sections.some(s=>s.text.includes("112 viviendas")));assert.doesNotMatch(JSON.stringify(sections),/98 viviendas|provisional/i);
// Client round 2: Section I cover carries the project title; the three market sheets share one state.
// S1 concept sequence: logo trace, scroll-driven morph into the two-block footprint, garden over its guides, built massing.
const step=id=>sections.find(s=>s.id===id);
assert.deepEqual(["trazo","trazo-edificio","trazo-jardin","jardin-final","edificio-jardin"].map(id=>step(id).effect ?? ""),["trace","morph","garden","planted","built"]);
assert.ok(step("trazo-edificio").scrub && step("trazo-jardin").scrub);
assert.equal(step("trazo-edificio").footprint.length,2);
// A cut creates two whole wings. Corresponding corners must keep a simple outline during the fold.
const {wings,footprint}=step("trazo-edificio");
assert.equal(wings?.length,2,"The logo must resolve into two wings, not one block per counter");
const turn=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
for(const [i,wing] of wings.entries()){
 assert.equal(wing.length,footprint[i].length);
 for(let k=0;k<=20;k++){
  const p=wing.map(([x,y],j)=>{
   const [a,b]=footprint[i][j],start=x+(i===0?-10:10);
   return [start+(a-start)*k/20,y+(b-y)*k/20];
  });
  const next=j=>p[(j+1)%p.length];
  for(const [j,a] of p.entries())for(const [l,b] of p.entries()){
   const c=next(j),d=next(l);
   assert.ok(!(turn(a,c,b)*turn(a,c,d)<0 && turn(b,d,a)*turn(b,d,c)<0),"Wing folds over itself");
  }
 }
}
const siteRoot=model.nodes.find(n=>n.name==="site_reference");
for (const [group,parts] of [["jardin",["Planting","Meadow","Court","Reserve"]],["estacionamiento",["Bay","Access","Cycle","Paint","Asphalt"]]]) {
 const node=siteRoot.children.map(i=>model.nodes[i]).find(n=>n.name===group);
 for(const part of parts)assert.ok(node?.children?.some(i=>model.nodes[i].name===group+"_"+part),group+" missing "+part);
}

for(const loop of step("trazo-edificio").footprint)assert.ok(loop.length>=4 && loop.every(([a,b])=>a>=0 && a<=130 && b>=0 && b<=110));
// Courtyard tables: thirteen, with room for the stools between them and none under the canopies on either side.
assert.equal(tables.length,13);
tables.forEach(([,[x,z]],i)=>{
 assert.ok(x>-15.95+.57&&x<23.95-.94,"table "+i+" under a canopy");
 for(const [,[u,v]] of tables.slice(0,i))assert.ok(Math.hypot(x-u,z-v)>1.9,"tables too close");
});
// Structural axes from the DWG, drawn as "M a b a b" segments inside the plot.
const axes=step("trazo-edificio").grid.split("M").filter(Boolean).map(p=>p.trim().split(/\s+/).map(Number));
assert.ok(axes.length>=20 && axes.every(p=>p.length===4 && p.every(Number.isFinite) && p.every((v,i)=>v>=0 && v<=(i%2?110:130))));
assert.ok(step("trazo-jardin").garden.split("M").filter(Boolean).length>100 && step("trazo-jardin").guides.every(g=>g.length===3 && g[2]>0));
assert.deepEqual(["title","subtitle"].map(k=>sections.find(s=>s.id==="seccion-i")[k]),["VIVIENDA ESTUDIANTIL - EK' BALAM","Metodología y análisis de sitio"]);
assert.deepEqual(sections.find(s=>s.id==="usuario").images.map(i=>i.src),["laminas/page-31.jpg","laminas/page-32.jpg","laminas/page-33.jpg"]);
for(const id of ["radio-influencia","perfil-estudiantil","oferta-analoga","anexo","mobiliario","vm-houses"])assert.ok(!sections.some(s=>s.id===id),id+" was removed");
// Blokey opens from walls only: never from plates, roof or cores, nor from the top of a wall. Its courses must bond.
for(const name of ["azotea","nivel_1_losa","nivel_2_elevadores_muro","nivel_4_vidrio"])assert.ok(names.has(name)&&!isWall(name,0),name+" is not a wall");
for(const name of ["prototipo_3_muro","nivel_2_muro","nivel_4_ladrillo"])assert.ok(names.has(name)&&isWall(name,0)&&!isWall(name,1),name+" is a wall");
// The building and its eight dwelling prototypes each bring geometry.
const revit=model.nodes.filter(n=>/^(edificio|prototipo_\d)$/.test(n.name));
assert.equal(revit.length,9);assert.ok(revit.every(n=>n.children?.length));
// Furniture loads apart: every floor and prototype has its set, and each entry points at a modelled shape with a 3x4 placement and the colour of the light there.
const furniture=await readFile(new URL("../modelo/muebles.glb",import.meta.url));
const furnitureNodes=JSON.parse(furniture.subarray(20,20+furniture.readUInt32LE(12)).toString()).nodes;
const placed=JSON.parse(furnitureNodes.find(n=>n.extras?.sets).extras.sets), shapes=new Set(furnitureNodes.map(n=>Number(/^mueble_(\d+)_/.exec(n.name)?.[1])));
for(const set of ["1","2","3","4",...sections.filter(s=>/^prototipo_/.test(s.focus)).map(s=>s.focus)])assert.ok(placed[set]?.length && placed[set].every(([id,...m])=>shapes.has(id) && m.length===15 && m.every(Number.isFinite)),"furniture of "+set);
// Interior tour and baked light: every file exists and stays light enough for a phone (megabytes).
for(const [name,limit] of [["maqueta.glb",10],["muebles.glb",7],["recorrido.glb",3],["luz.webp",3],["luz-viviendas.webp",1],["luz-suelo.webp",1]]){
 const {size}=await stat(here("../modelo/"+name));assert.ok(size>1000 && size<limit*1e6,name+" weighs "+size);
}
// Renders: each one marks a part of its level that holds furniture, so a moved plan cannot leave a mark over empty floor.
const renders=sections.find(s=>s.id==="renders").carousel;
assert.equal(renders.length,24);assert.equal(new Set(renders.map(c=>c.src)).size,24,"no repeated render");
for(const {label,place,level,floor,area,view} of renders){
  if(view)assert.ok(view.length===2&&paved([[area]],...view[0]),label+" view must start inside its room");
 assert.ok(place.startsWith(level?zoning[level-1].label+" · ":"Exterior · ")&&area.length>=3&&area.flat().every(Number.isFinite),label+" place");
 if(!level){assert.ok(Number.isFinite(floor),label+" height");continue;}
 assert.ok(placed[level].some(([,...m])=>paved([[area]],m[3],m[7])),label+" marks an empty spot on level "+level);
}
assert.ok(sections.filter(s=>/^prototipo_/.test(s.focus)).every(s=>Number.isFinite(s.cut)),"each prototype has its cut height");
assert.deepEqual(courses[0],[0,0]);
for(const [x,y] of courses)if(y)assert.equal(courses.filter(([u,v])=>v===y-block.height&&Math.abs(u-x)===block.length/2).length,2,"each block sits across two below");
// Client, 2026-12-15: both blocks have laundry and cleaning room on every floor, and a kitchen on the first one; the model furnishes them too.
{
 const halves=places=>new Set(places?.map(rings=>rings[0][0][0]<4)).size;
 assert.equal(zoning.length,4);
 for(const [i,{label,areas}] of zoning.entries()){
  for(const [name,places] of Object.entries(areas)){assert.ok(zoneColors[name],name+" has no color");for(const ring of places.flat())assert.ok(ring.length>2 && ring.flat().every(Number.isFinite),label+" "+name);}
  for(const name of ["Lavandería","Cuarto de aseo","Dormitorio","Escaleras",...(i===1?["Cocina"]:[])])assert.equal(halves(areas[name]),2,label+" lacks "+name+" in one block");
  const inside=(x0,x1,y0,y1)=>placed[i+1].filter(m=>m[4]>x0&&m[4]<x1&&m[8]>y0&&m[8]<y1).length;
  assert.ok(inside(-11,-2,-19.5,-10)>15 && inside(9,18,-20,-12)>15,label+" lacks laundry furniture in one block");
  if(i===1)assert.ok(inside(-22,-17,-9,7)>3 && inside(26,31,-12,3)>3,"first floor lacks a kitchen in one block");
 }
}
console.log(`Verified ${sections.length} states, five sections, camera targets, GLB references and sheet assets.`);
