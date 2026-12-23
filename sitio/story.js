const titles={"cover": "Portada", "I": "SECCIÓN I: METODOLOGÍA Y ANÁLISIS DE SITIO", "II": "SECCIÓN II: ESTUDIO DE MERCADO", "III": "SECCIÓN III: NORMATIVIDAD DE EDIFICACIÓN Y VIVIENDA (CEV)", "IV": "SECCIÓN IV: VIVIENDAS Y EVALUACIÓN NORMATIVA", "V": "SECCIÓN V: PROPUESTA DE ZONIFICACIÓN DE CONJUNTO", "free": "Recorrido libre"};
const $=s=>document.querySelector(s);
function el(tag,text){const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;}
function link(s,label){const a=el("a",label);a.href="#"+s.id;return a;}
function disclosures(parent,label){const d=el("details");d.append(el("summary",label));parent.append(d);return d;}
const menu=$("#menu"),drawer=$("#drawer");
const tabs={"I":"Sitio","II":"Mercado","III":"Normativa","IV":"Viviendas","V":"Conjunto","free":"Explorar en 3D"};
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
 const profiles=Boolean(s.profiles), options=s.profiles||s.layers, symbology=options.some(o=>o.points);
 const group=el("div");group.className="study-choices"+(symbology?" symbology":"");group.setAttribute("role","group");group.setAttribute("aria-label",profiles?"Seleccionar corte":s.legend?"Seleccionar mapa de riesgo":symbology?"Simbología de infraestructura":"Vista del centroide");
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
  }else if(!symbology){
   const image=choice.map?{src:choice.map,alt:"Mapa: "+choice.label}:s.images[i];
   const fallback=new Image();fallback.className="layer-fallback";fallback.loading="lazy";fallback.alt=image.alt;fallback.src=image.src;figure.append(fallback);
  }
  figure.append(desc);
  document.dispatchEvent(new CustomEvent("study:choice",{detail:{id:s.id,node:choice.node}}));
 }
 buttons.forEach((b,i)=>b.onclick=()=>select(i));panel.append(group,figure);
 if(s.legend){
  const legend=el("ul");legend.className="risk-legend";legend.setAttribute("aria-label","Simbología");
  for(const [label,color] of s.legend){const li=el("li",label);li.style.setProperty("--level-color",color);legend.append(li);}
  const notes=el("ul");notes.className="risk-notes";for(const t of s.notes)notes.append(el("li",t));
  panel.append(legend,notes);
 }
 select(0);
}
// Zoning: one button per floor; the viewer cuts the building there and paints the same areas the legend lists.
function zoningChoices(panel,s,{floors,zoneColors}){
 const group=el("div"),legend=el("ul");group.className="study-choices";group.setAttribute("role","group");group.setAttribute("aria-label","Seleccionar nivel");
 legend.className="risk-legend zone-legend";legend.setAttribute("aria-live","polite");
 const buttons=floors.map((f,i)=>{const b=el("button",f.label);b.type="button";b.onclick=()=>select(i);group.append(b);return b;});
 function select(i){
  group.dataset.selected=i+1;buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));legend.setAttribute("aria-label","Zonas: "+floors[i].label);
  legend.replaceChildren(...Object.keys(floors[i].areas).map(name=>{const li=el("li",name);li.style.setProperty("--level-color",zoneColors[name]);return li;}));
  document.dispatchEvent(new CustomEvent("study:choice",{detail:{id:s.id}}));
 }
 panel.append(group,legend);select(0);
}
// PRE-06 flora: one button per species (also chosen by touching a tree in the viewer); the card shows its sheet row.
function floraCard(panel,s){
 const group=el("div");group.className="study-choices";group.setAttribute("role","group");group.setAttribute("aria-label","Seleccionar especie de árbol");
 const card=el("figure");card.className="study-reading flora-card";card.setAttribute("aria-live","polite");
 const fields=[["height","Altura"],["crown","Diámetro de copa"],["foliage","Follaje"],["root","Tipo de raíz"],["rootDepth","Profundidad de raíz"],["sun","Requerimiento solar"],["notes","Observaciones"]];
 const buttons=s.flora.map((f,i)=>{const b=el("button",f.name);b.type="button";b.dataset.node=f.node;b.style.setProperty("--choice-color",f.color);b.onclick=()=>select(i);group.append(b);return b;});
 function select(i){
  const f=s.flora[i],list=el("dl");group.dataset.selected=f.node;
  buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
  for(const [key,label] of fields){const row=el("div");row.append(el("dt",label),el("dd",f[key]));list.append(row);}
  card.replaceChildren(el("strong",f.name+" ("+f.scientific+")"),list);
  document.dispatchEvent(new CustomEvent("study:choice",{detail:{id:s.id,node:f.node}}));
 }
 panel.append(group,card);select(0);
}
// PRE-12 layout: the UAM logo in a round bubble, followed by the sheet's three text blocks.
function conceptBubble(panel,s){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
 svg.setAttribute("viewBox","2 10 204 90");svg.setAttribute("role","img");svg.setAttribute("aria-label","Logo de la UAM");
 path.setAttribute("d",s.logo);path.setAttribute("fill-rule","evenodd");svg.append(path);
 const bubble=el("figure");bubble.className="concept-bubble";bubble.append(svg);panel.classList.add("concept-panel");panel.append(bubble);
 for(const b of s.concept){
  const block=el("div");block.className="concept-block";block.append(el("h3",b.title));
  if(b.lead)block.append(el("p",b.lead));
  if(b.items.length>1){const list=el("ul");for(const t of b.items)list.append(el("li",t));block.append(list);}
  else block.append(el("p",b.items[0]));
  panel.append(block);
 }
}
// Opens the interior tour, at the place with that name if one is given.
function walkButton(place,label="Recorrer el interior",b=el("button",label)){
 b.type="button";b.classList.add("walk");
 b.onclick=()=>document.dispatchEvent(new CustomEvent("tour:start",{detail:{label:place?.(),state:s=>{b.disabled=s==="loading";b.textContent=s==="loading"?"Abriendo las puertas…":s==="failed"?"No se pudo abrir":label;}}}));
 return b;
}
// Renders: the chosen carousel image, large, next to its place in the building.
function renderView(panel,s){
 const figure=el("figure"),open=el("button"),img=new Image(),caption=el("figcaption"),gallery=s.carousel.map(c=>({src:c.src,alt:c.label+" · "+c.place}));
 let index=0;figure.className="render-view";open.type="button";open.setAttribute("aria-haspopup","dialog");open.append(img);caption.setAttribute("aria-live","polite");figure.append(open,caption);
 const enter=walkButton(()=>s.carousel[index].label,"Entrar a este espacio");panel.append(figure,enter);
 img.loading="lazy";
 open.onclick=()=>document.dispatchEvent(new CustomEvent("photo-open",{detail:{items:gallery,index,trigger:open}}));
 document.addEventListener("study:item",e=>{
  if(e.detail.id!==s.id)return;
  const c=e.detail.item;index=e.detail.index;img.src=c.src;img.alt=c.alt;open.setAttribute("aria-label","Ampliar render: "+c.label);enter.hidden=!c.level;
  caption.replaceChildren(el("strong",c.label),el("span",c.place));
 });
}
// Bottom carousel for any section with a `carousel` list; the viewer frames the selected item's node/camera.
function carousel(s){
 const root=el("div"),track=el("ul"),prev=el("button","‹"),next=el("button","›"),n=s.carousel.length;let index=0,swipe;
 root.className="carousel";root.dataset.section=s.id;root.dataset.side=s.side||"left";root.hidden=true;root.setAttribute("role","group");root.setAttribute("aria-roledescription","carrusel");root.setAttribute("aria-label",s.carouselLabel??s.label);
 prev.type=next.type="button";prev.className="carousel-prev";next.className="carousel-next";prev.setAttribute("aria-label","Anterior");next.setAttribute("aria-label","Siguiente");
 const gallery=s.carousel.map(c=>({src:c.src,alt:c.label+" · "+c.alt}));
 const buttons=s.carousel.map((c,i)=>{
  const li=el("li"),b=el("button"),img=new Image();b.type="button";img.loading="lazy";img.src=c.src;img.alt=c.alt;img.draggable=false;li.style.setProperty("--i",i);
  b.append(img,el("span",c.label));li.append(b);track.append(li);
  b.onclick=()=>{if(swipe===false){swipe=null;return;}if(i===index)document.dispatchEvent(new CustomEvent("photo-open",{detail:{items:gallery,index:i,trigger:b}}));else select(i);};
  return b;
 });
 function select(i,focus){
  index=(i+n)%n;track.style.setProperty("--index",index);
  buttons.forEach((b,j)=>{b.setAttribute("aria-current",String(j===index));b.setAttribute("aria-label",s.carousel[j].label+(j===index?" · ampliar imagen":""));});
  if(focus)buttons[index].focus({preventScroll:true});
  document.dispatchEvent(new CustomEvent("study:item",{detail:{id:s.id,index,item:s.carousel[index]}}));
 }
 prev.onclick=()=>select(index-1);next.onclick=()=>select(index+1);
 root.addEventListener("keydown",e=>{const d={ArrowLeft:-1,ArrowRight:1}[e.key];if(d){e.preventDefault();select(index+d,true);}});
 track.onpointerdown=e=>{swipe=e.clientX;};
 // A swipe leaves swipe===false so the click that follows it is ignored.
 track.onpointerup=e=>{const dx=e.clientX-(swipe??e.clientX);swipe=null;if(Math.abs(dx)>40){swipe=false;setTimeout(()=>{if(swipe===false)swipe=null;});select(index+(dx<0?1:-1));}};
 root.append(prev,track,next);document.body.append(root);select(0);
 return root;
}

function createSheetViewer(){
 const dialog=$("#sheet-dialog"),stage=dialog.querySelector(".sheet-stage"),image=stage.querySelector("img");
 const prev=$("#sheet-prev"),next=$("#sheet-next");let sheets=[],index=0,trigger,zoom=false,x=0,y=0,drag,dragged=false;
 function position(){
  const fit=Math.min(stage.clientWidth/image.naturalWidth,stage.clientHeight/image.naturalHeight);
  const bx=zoom?Math.max(0,(image.naturalWidth*fit*2-stage.clientWidth)/2):0;
  const by=zoom?Math.max(0,(image.naturalHeight*fit*2-stage.clientHeight)/2):0;
  x=Math.min(bx,Math.max(-bx,x))||0;y=Math.min(by,Math.max(-by,y))||0;
  image.style.transform=`translate(${x}px,${y}px) scale(${zoom?2:1})`;
 }
 function setZoom(value){zoom=value;x=y=0;position();stage.setAttribute("aria-pressed",String(zoom));stage.setAttribute("aria-label",zoom?"Restablecer tamaño":"Ampliar imagen al doble");}
 function show(i){
  if(i<0||i>=sheets.length)return;
  index=i;const sheet=sheets[i];image.src=sheet.src;image.alt=sheet.alt;$("#sheet-caption").textContent=sheet.alt;
  $("#sheet-count").textContent=(i+1)+" / "+sheets.length;$("#sheet-original").href=sheet.src;
  prev.disabled=!i;next.disabled=i===sheets.length-1;setZoom(false);
 }
 prev.onclick=()=>show(index-1);next.onclick=()=>show(index+1);$("#sheet-close").onclick=()=>dialog.close();
 dialog.addEventListener("keydown",e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();show(index+(e.key==="ArrowRight"?1:-1));}});
 dialog.addEventListener("close",()=>{trigger?.focus({preventScroll:true});drag=null;});
 stage.onclick=e=>{if(e.detail===0||!dragged)setZoom(!zoom);dragged=false;};
 stage.onpointerdown=e=>{dragged=false;if(zoom){drag=[e.clientX,e.clientY,x,y];stage.setPointerCapture(e.pointerId);}};
 stage.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1];if(Math.hypot(dx,dy)>3)dragged=true;x=drag[2]+dx;y=drag[3]+dy;position();};
 stage.onlostpointercapture=()=>{drag=null;};image.onload=position;new ResizeObserver(position).observe(stage);
 // The viewer's PRE-05 photo pins open their photos in this same dialog.
 document.addEventListener("photo-open",e=>{sheets=e.detail.items;trigger=e.detail.trigger;dialog.showModal();show(e.detail.index);});
 return (panel,items)=>{
  const button=el("button");button.type="button";button.className="sheet-preview";button.setAttribute("aria-haspopup","dialog");
  const thumb=new Image();thumb.loading="lazy";thumb.src=items[0].src.replace("laminas/","miniaturas/").replace(".jpg",".webp");thumb.alt=items[0].alt;
  button.append(thumb,el("span","Ampliar lámina · 1 / "+items.length));panel.append(button);
  button.onclick=()=>{sheets=items;trigger=button;dialog.showModal();show(0);};
 };
}

async function init(){
 const res=await fetch("sections.json");if(!res.ok)throw Error(res.status);const sections=await res.json(),zoning=await import("./zoning.js");
 const addSheets=createSheetViewer();
 const parts=[],links=[],chapterLinks=new Map(),groups=new Map(),carousels=new Map();
 for(const [i,s] of sections.entries()){
  const chapter=s.section || (i ? "free" : "cover");
  const part=el("section");part.id=s.id;part.dataset.side=s.side||"left";part.dataset.chapter=chapter;
  const panel=el("div");panel.className=s.divider?"divider-heading":"panel";
  if(s.divider)part.className="divider";
  if(s.scrub)part.classList.add("scrub");
  if(s.section){
   panel.append(el("small","SECCIÓN "+s.section+(s.item?" · "+s.item:"")));
   if(s.key){const chip=el("span",s.key);chip.className="sheet-key";panel.append(chip);}
  }
  panel.append(el(i?"h2":"h1",s.title));
  if(s.subtitle){const sub=el("p",s.subtitle);sub.className="subtitle";panel.append(sub);}
  if(s.stats){
   const stats=el("dl");stats.className="stats";
   for(const [value,label] of s.stats){const tile=el("div");tile.append(el("dt",label),el("dd",value));stats.append(tile);}
   panel.append(stats);
  }
  if(s.zones){
   const legend=el("ul");legend.className="risk-legend zone-legend";legend.setAttribute("aria-label","Colores en la maqueta");
   for(const z of s.zones){const li=el("li",z.label);li.style.setProperty("--level-color",z.color);legend.append(li);}
   panel.append(legend);
  }
  for(const t of (Array.isArray(s.text)?s.text:[s.text]).filter(Boolean)){
   const words=t.split(/\s+/);
   if(words.length<=70)panel.append(el("p",t));
   else{panel.append(el("p",words.slice(0,70).join(" ")));disclosures(panel,"Ver más").append(el("p",words.slice(70).join(" ")));}
  }
  if(s.list){const list=el("ul");list.className="contents";list.append(...s.list.map(v=>el("li",v)));panel.append(list);}
  if(s.concept)conceptBubble(panel,s);
  if(!i){
   const paths=el("nav");paths.className="project-paths";paths.setAttribute("aria-label","Explorar la propuesta");
   paths.append(link({id:"seccion-i"},"Ver el proyecto"),walkButton(),link({id:"recorrido-libre"},"Explorar en 3D"));
   const help=el("button","¿Cómo usar la maqueta?");help.type="button";help.className="guide-open";paths.append(help);
   panel.append(paths);
   const cue=link({id:"seccion-i"},"↓");cue.className="scroll-cue";cue.setAttribute("aria-label","Ir a la primera sección");part.append(cue);
  }
  if(s.profiles || s.layers)studyChoices(panel,s);
  if(s.id==="zonificacion")zoningChoices(panel,s,zoning);
  if(s.flora)floraCard(panel,s);
  if(s.carousel?.[0].area)renderView(panel,s);
  if(s.carousel){carousels.set(s.id,carousel(s));part.classList.add("has-carousel");}
  if(s.table){const labels={"poligonal":"Medidas del terreno","cos-cus":"Límites de ocupación","flora-fauna":"Fauna del entorno","absorcion":"Distribución del área libre","numero-viviendas":"Comparar estimaciones","programa":"Superficies por ambiente","viabilidad":"Costos e ingresos estimados"};
   const d=disclosures(panel,labels[s.id]??"Comparar dimensiones");const wrap=el("div");wrap.className="scroll-table";const table=el("table");const head=table.createTHead().insertRow();for(const v of s.table.headers)head.append(el("th",v));const body=table.createTBody();for(const row of s.table.rows){const tr=body.insertRow();for(const v of row){
    const cell=el("td");if(/^(pasa|cumple|no pasa|no cumple)$/i.test(v)){
     const badge=el("span",v);badge.className="verdict "+(/^no /i.test(v)?"fail":"pass");cell.append(badge);
    }else cell.textContent=v;tr.append(cell);
   }}wrap.append(table);d.append(wrap);}
  const sheets=s.images.filter(im=>im.src.endsWith(".jpg"));
  if(sheets.length)addSheets(panel,sheets);
  part.append(panel);parts.push(part);$("#story").append(part);
  if(tabs[chapter] && s.id!=="creditos" && !chapterLinks.has(chapter)){
   const a=link(s,tabs[chapter]);a.title=titles[chapter];
   $("#chapters").append(a);chapterLinks.set(chapter,a);
  }
  if(s.divider){
   const group=el("div");group.append(el("h3",titles[chapter]));$("#drawer nav").append(group);groups.set(chapter,group);
  }
  if(s.item){
   const group=groups.get(chapter);let a=group.querySelector('[data-item="'+s.item+'"]');
   if(!a){a=link(s,s.item+". "+s.label);a.dataset.item=s.item;group.append(a);}
   links.push(a);
  }else links.push(chapterLinks.get(chapter));

 }
 $("#loading").remove();let active=-1,queued=false;const journey=locationJourney(document.getElementById("localizacion"));
 // A scrub state is taller than the screen; its scroll progress (0-1) drives the viewer, forward and backward.
 function scrub(i){
  if(!sections[i].scrub)return;
  const rect=parts[i].getBoundingClientRect(),value=Math.min(1,Math.max(0,-rect.top/Math.max(1,rect.height-innerHeight)));
  document.dispatchEvent(new CustomEvent("study:progress",{detail:{id:sections[i].id,value}}));
 }
 // As a card scrolls out, keep its content below the fixed camera controls.
 const toolbar=$("#view-tools");
 const guide=$("#guide");for(const b of document.querySelectorAll(".guide-open"))b.onclick=()=>guide.showModal();
 const behavior=()=>matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth";
 const go=i=>parts[Math.max(0,Math.min(parts.length-1,i))].scrollIntoView({behavior:behavior()});
 $("#step-prev").onclick=()=>go(active-1);$("#step-next").onclick=()=>go(active+1);
 let exitingCard;
 function clearToolbar(i){
  const tools=toolbar.getBoundingClientRect();
  let card,cut;
  if(tools.width){
   for(const section of [parts[i-1],parts[i]]){
    const panel=section?.querySelector(".panel,.divider-heading");
    if(!panel)continue;
    const r=panel.getBoundingClientRect();
    if(r.right>tools.left && r.bottom>0 && r.top<tools.bottom+8){
     card=panel;cut=tools.bottom+8-r.top;break;
    }
   }
  }
  if(exitingCard && exitingCard!==card)exitingCard.style.removeProperty("clip-path");
  if(card)card.style.clipPath="inset("+cut+"px -48px -48px)";
  exitingCard=card;
 }
 function update(){queued=false;const y=innerHeight*.55;let i=parts.findIndex(p=>p.getBoundingClientRect().bottom>y);if(i<0)i=parts.length-1;journey(sections[i].id==="localizacion");clearToolbar(i);if(i===active){scrub(i);return;}active=i;
  for(const a of [...links,...chapterLinks.values()])a?.removeAttribute("aria-current");links[i]?.setAttribute("aria-current","location");
  const chapter=parts[i].dataset.chapter,tab=chapterLinks.get(chapter);tab?.setAttribute("aria-current","location");
  // The tab underline fills as the reader moves through its chapter.
  const inChapter=parts.filter(p=>p.dataset.chapter===chapter);tab?.style.setProperty("--read",(inChapter.indexOf(parts[i])+1)/inChapter.length);
  for(const p of parts)p.classList.toggle("is-active",p===parts[i]);
  $("#step-count").textContent=(i+1)+" / "+parts.length;$("#step-prev").disabled=!i;$("#step-next").disabled=i===parts.length-1;
  $("#folio").textContent=[sections[i].key,sections[i].title].filter(Boolean).join(" · ");
  for(const [id,c] of carousels)c.hidden=id!==sections[i].id;
  document.documentElement.dataset.section=sections[i].id;document.dispatchEvent(new CustomEvent("study:section",{detail:{section:sections[i]}}));scrub(i);}
 function queue(){if(!queued){queued=true;requestAnimationFrame(update);}}
 addEventListener("scroll",queue,{passive:true});addEventListener("resize",queue);
 const layoutObserver=new ResizeObserver(queue);layoutObserver.observe($("#story"));layoutObserver.observe(toolbar);
 document.addEventListener("keydown",e=>{
  if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!drawer.hidden||document.querySelector("dialog[open]"))return;
  if(document.documentElement.classList.contains("touring"))return;
  if(e.target.closest?.("input,textarea,select,button,summary,[contenteditable=true],[role=slider]"))return;
  if(e.key.toLowerCase()==="f"){
   if(!e.repeat && document.fullscreenEnabled){e.preventDefault();(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{});}
   return;
  }
  if(e.key.toLowerCase()==="h"){document.documentElement.classList.toggle("clean");return;}
  if(e.key===" " && e.target.closest?.("a[href]"))return;
  const next={ArrowRight:active+1,PageDown:active+1," ":active+1,ArrowLeft:active-1,PageUp:active-1,Home:0,End:parts.length-1}[e.key];
  if(next===undefined)return;e.preventDefault();
  go(next);
 });
 walkButton(null,undefined,$("#walk"));
 $("#back-story").onclick=()=>parts[Math.max(0,active-1)].scrollIntoView();
 if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();update();
 try{await (await import("./viewer.js")).start(sections);}
 catch(error){$("#scene-caption").textContent="Vista sin 3D · Puedes explorar el proyecto y sus planos";console.warn("3D unavailable",error);}
}
init().catch(e=>{if($("#loading"))$("#loading").textContent="No se pudo cargar el recorrido. Recarga la página.";console.error(e);});



