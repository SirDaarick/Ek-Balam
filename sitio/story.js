const titles={"cover": "Portada", "I": "SECCIÓN I: METODOLOGÍA Y ANÁLISIS DE SITIO", "II": "SECCIÓN II: ESTUDIO DE MERCADO", "III": "SECCIÓN III: ESTUDIO DE ÁREAS Y MODELOS ANÁLOGOS", "IV": "SECCIÓN IV: NORMATIVIDAD DE EDIFICACIÓN Y VIVIENDA (CEV)", "V": "SECCIÓN V: PROPUESTAS DE PROTOTIPOS ARQUITECTÓNICOS Y EVALUACIÓN NORMATIVA", "VI": "SECCIÓN VI: PROPUESTA DE ZONIFICACIÓN DE CONJUNTO", "free": "Recorrido libre"};
const $=s=>document.querySelector(s);
function el(tag,text){const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;}
function link(s,label){const a=el("a",label);a.href="#"+s.id;return a;}
function disclosures(parent,label){const d=el("details");d.append(el("summary",label));parent.append(d);return d;}
const menu=$("#menu"),drawer=$("#drawer");
function toggle(open){drawer.hidden=!open;menu.setAttribute("aria-expanded",String(open));menu.setAttribute("aria-label",open?"Cerrar índice de secciones":"Abrir índice de secciones");}
menu.onclick=()=>toggle(drawer.hidden);
drawer.onclick=e=>{if(e.target.closest("a"))toggle(false);};
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!drawer.hidden){toggle(false);menu.focus();}});
document.addEventListener("pointerdown",e=>{if(!drawer.hidden&&!e.target.closest("#drawer,#menu"))toggle(false);});
function locationJourney(section){
 const steps=["Ciudad de México","Alcaldía Coyoacán","CTM IX Culhuacán","Terreno del proyecto"];
 const svgNS="http://www.w3.org/2000/svg", stage=el("div");stage.id="location-map";stage.hidden=true;
 // The last two maps share one CAD coordinate frame and parcel.
 const frames=[["cdmx",206,-5,502,628,445,307],["coyoacan",-6,4,655,405,552,243],["culhuacan",31,-3,378,518,276.5,313.5],["predio",219,269,115,89,276.5,313.5]];
 const layers=frames.map(([file,x,y,w,h,cx,cy],i)=>{
  const svg=document.createElementNS(svgNS,"svg");svg.setAttribute("viewBox",[x,y,w,h].join(" "));svg.setAttribute("aria-label",steps[i]);svg.setAttribute("role","img");
  const use=document.createElementNS(svgNS,"use");use.setAttribute("href","mapas/"+file+".svg#map");svg.append(use);stage.append(svg);return {svg,x,y,w,h,cx,cy};
 });
 const label=el("div");label.className="journey-label";stage.append(label);document.body.prepend(stage);
 const indicator=el("p");indicator.className="journey-step";section.querySelector(".panel").insertBefore(indicator,section.querySelector("details"));
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 return active=>{
  if(!active){stage.hidden=true;return;}
  const rect=section.getBoundingClientRect(),p=Math.min(3,Math.max(0,-rect.top/Math.max(1,rect.height-innerHeight)*3.45));
  const index=Math.floor(p),mix=p-index,fade=reduced.matches?0:Math.max(0,(mix-.55)/.45);
  const live=document.querySelector("canvas").dataset.ready==="true";
  stage.hidden=index===3&&live;stage.style.opacity=index===2&&live?1-fade:1;
  for(const [i,l] of layers.entries()){
   const zoom=i===index&&!reduced.matches?1+mix*1.4:1;
   l.svg.setAttribute("aria-hidden",String(i!==index));
   l.svg.style.opacity=i===index?1-fade:i===index+1?fade:0;
   let box=[l.cx+(l.x-l.cx)/zoom,l.cy+(l.y-l.cy)/zoom,l.w/zoom,l.h/zoom];
   if(i===2 && index===2 && !reduced.matches){
    const next=layers[3], t=mix*mix*(3-2*mix);
    const w=l.w*(next.w/l.w)**t, h=l.h*(next.h/l.h)**t;
    const cx=(l.x+l.w/2)*(1-t)+(next.x+next.w/2)*t, cy=(l.y+l.h/2)*(1-t)+(next.y+next.h/2)*t;
    box=[cx-w/2,cy-h/2,w,h];
   }
   l.svg.setAttribute("viewBox",box.join(" "));
  }
  const text=(index+1)+" / 4 · "+steps[index];if(indicator.textContent!==text){indicator.textContent=text;label.textContent=steps[index];}
 };
}
function profileChart(profile) {
 const ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg");
 svg.setAttribute("viewBox","0 0 288 100");svg.setAttribute("role","img");
 svg.setAttribute("aria-label","Perfil "+profile.label+". "+profile.description);
 function add(tag,attrs,text){
  const n=document.createElementNS(ns,tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  if(text)n.textContent=text;svg.append(n);return n;
 }
 const x=d=>30+244*d/profile.length, y=h=>12-9*h;
 for(const h of [0,-2,-4,-6]){
  add("line",{x1:30,x2:274,y1:y(h),y2:y(h),stroke:"#d4dee7"});
  add("text",{x:24,y:y(h)+4,"text-anchor":"end"},(h||"0")+"");
 }
 const points=profile.points.map(([d,h])=>x(d)+","+y(h)).join(" ");
 add("polygon",{points:points+" 274,73 30,73",fill:profile.color,opacity:".09"});
 add("polyline",{points,fill:"none",stroke:profile.color,"stroke-width":2.5,"stroke-linejoin":"round"});
 add("text",{x:30,y:91},"0 m");add("text",{x:274,y:91,"text-anchor":"end"},profile.length+" m");
 return svg;
}
function studyChoices(panel,s){
 const profiles=Boolean(s.profiles), options=s.profiles||s.layers;
 const group=el("div");group.className="study-choices";group.setAttribute("role","group");group.setAttribute("aria-label",profiles?"Seleccionar corte":"Vista del centroide");
 const figure=el("figure");figure.className="study-reading";
 const desc=el("figcaption");desc.setAttribute("aria-live","polite");
 const buttons=options.map(o=>{
  const b=el("button",profiles?"Corte "+o.label:o.label);b.type="button";b.dataset.node=o.node;
  if(o.color)b.style.setProperty("--choice-color",o.color);group.append(b);return b;
 });
 function select(i){
  const choice=options[i];group.dataset.selected=choice.node;
  buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
  desc.textContent=choice.description;figure.replaceChildren();
  if(profiles){
   figure.append(el("strong","Perfil "+choice.label+" · cota relativa (m)"),profileChart(choice));
  }else{
   const fallback=new Image();fallback.className="layer-fallback";fallback.alt=s.images[i].alt;fallback.src=s.images[i].src;figure.append(fallback);
  }
  figure.append(desc);
  document.dispatchEvent(new CustomEvent("study:choice",{detail:{id:s.id,node:choice.node}}));
 }
 buttons.forEach((b,i)=>b.onclick=()=>select(i));panel.append(group,figure);select(0);
 if(profiles){const note=el("small","Perfiles del estudio, con escala vertical ampliada. El relieve 3D se estima entre curvas; el gris indica zonas sin cota determinada.");note.className="profile-note";panel.append(note);}
}

async function init(){
 const res=await fetch("sections.json");if(!res.ok)throw Error(res.status);const sections=await res.json();
 const parts=[],links=[],chapterLinks=new Map(),groups=new Map();
 for(const [i,s] of sections.entries()){
  const chapter=s.section || (i ? "free" : "cover");
  const part=el("section");part.id=s.id;part.dataset.side=s.side||"left";part.dataset.chapter=chapter;
  const panel=el("div");panel.className="panel";panel.append(el("small",i ? (chapter === "V" ? s.label.replace(/^5\.\d+ /,"") : titles[chapter]) : "Culhuacán · Ciudad de México"),el(i?"h2":"h1",s.title));
  for(const t of Array.isArray(s.text)?s.text:[s.text])panel.append(el("p",t));
  if(!i){
   const paths=el("nav");paths.className="project-paths";paths.setAttribute("aria-label","Explorar la propuesta");
   for(const [id,label] of [["programa","Conocer el edificio"],["prototipo-1","Ver las viviendas"],["recorrido-libre","Explorar en 3D"]])paths.append(link({id},label));
   panel.append(paths);
  }
  if(s.profiles || s.layers)studyChoices(panel,s);
  if(s.table){const labels={"poligonal":"Medidas del terreno","cos-cus":"Límites de ocupación","flora-fauna":"Fauna del entorno","absorcion":"Distribución del área libre","numero-viviendas":"Comparar estimaciones","programa":"Superficies por ambiente","oferta-analoga":"Comparar rentas","viabilidad":"Costos e ingresos estimados"};
   const d=disclosures(panel,labels[s.id]??"Comparar dimensiones");const wrap=el("div");wrap.className="scroll-table";const table=el("table");const head=table.createTHead().insertRow();for(const v of s.table.headers)head.append(el("th",v));const body=table.createTBody();for(const row of s.table.rows){const tr=body.insertRow();for(const v of row)tr.append(el("td",v));}wrap.append(table);d.append(wrap);}
  const imgs=s.images??(s.image?[{src:s.image,alt:s.alt||s.title}]:[]);
  if(imgs.length && (s.id==="concepto" || s.id.includes("anexo") || chapter==="V")){
   const preview=link(s,"");preview.href=imgs[0].src;preview.target="_blank";preview.rel="noopener";preview.className="sheet-preview";
   const im=new Image();im.loading="lazy";im.src=imgs[0].src;im.alt=imgs[0].alt;preview.append(im);panel.append(preview);
  }
  if(imgs.length){
   const galleryLabels=["","Mapas del sitio","Detalles de diseño","Esquemas del proyecto","Planos del conjunto","Plantas, cortes y dimensiones","Datos del estudio","Referentes de vivienda"];
   const d=disclosures(panel,galleryLabels[chapter] || "Ver planos");for(const im of imgs){const f=el("figure"),a=el("a");a.href=im.src;a.target="_blank";a.rel="noopener";const image=new Image();image.loading="lazy";image.src=im.src;image.alt=im.alt;a.append(image);f.append(a,el("figcaption",im.alt));d.append(f);}}
  part.append(panel);parts.push(part);$("#story").append(part);
  if(!groups.has(chapter)){const a=link(s,s.section || (i ? "3D" : "◇"));a.title=titles[chapter];a.setAttribute("aria-label",titles[chapter]);$("#chapters").append(a);chapterLinks.set(chapter,a);const group=el("div");group.append(el("h3",titles[chapter]));$("#drawer nav").append(group);groups.set(chapter,group);}
  const a=link(s,chapter==="V"?s.label+" · "+s.title:s.label);links.push(a);groups.get(chapter).append(a);
 }
 $("#loading").remove();let active=-1,queued=false;const journey=locationJourney(document.getElementById("localizacion"));
 function update(){queued=false;const y=innerHeight*.55;let i=parts.findIndex(p=>p.getBoundingClientRect().bottom>y);if(i<0)i=parts.length-1;journey(sections[i].id==="localizacion");if(i===active)return;active=i;
  for(const a of [...links,...chapterLinks.values()])a.removeAttribute("aria-current");links[i].setAttribute("aria-current","location");chapterLinks.get(parts[i].dataset.chapter).setAttribute("aria-current","location");
  $("#folio").textContent=i ? "Proyecto / "+titles[parts[i].dataset.chapter] : "Equipo 1 · 7AM02 · Composición Arquitectónica VII";
  document.documentElement.dataset.section=sections[i].id;document.dispatchEvent(new CustomEvent("study:section",{detail:{section:sections[i]}}));}
 function queue(){if(!queued){queued=true;requestAnimationFrame(update);}}
 addEventListener("scroll",queue,{passive:true});addEventListener("resize",queue);new ResizeObserver(queue).observe($("#story"));
 $("#back-story").onclick=()=>parts[Math.max(0,active-1)].scrollIntoView();
 function connectScrollTrigger(){if(window.gsap&&window.ScrollTrigger){gsap.registerPlugin(ScrollTrigger);ScrollTrigger.create({start:0,end:"max",onUpdate:queue});}}if(document.readyState==="complete")connectScrollTrigger();else addEventListener("load",connectScrollTrigger,{once:true});
 if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();update();
 try{await (await import("./viewer.js")).start(sections);}
 catch(error){$("#scene-caption").textContent="Vista sin 3D · Puedes explorar el proyecto y sus planos";console.warn("3D unavailable",error);}
}
init().catch(e=>{if($("#loading"))$("#loading").textContent="No se pudo cargar el recorrido. Recarga la página.";console.error(e);});



