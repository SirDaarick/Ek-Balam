import * as THREE from "three";
import { makeParking, walkTop } from "./streets.js";

// ARQ-1 sheet coordinates (points) in the unrotated, metre-based site_reference.
const plan = (x,y) => new THREE.Vector3((2118.08-x)/13.5-75.81842,0,(1501.76-y)/13.5-49.41611);
const front = y => plan(196.04-(y-89.12)*.00612,y);
const service = x => plan(x,1501.76);
const metal=0xc8b99e, frame=0x405958, wood=0xb17a4c, recess=0x26323a, stone=0xe7dfcd, glass=0x568292;
const tau=2*Math.PI;

// Reuse a small library of curved profiles rather than one mesh per picket.
function curvedBar(bend,segments=12,sides=6) {
  const points=Array.from({length:13},(_,i)=>{
    const t=i/12;
    return new THREE.Vector3(0,1.65*t,bend*Math.sin(t*tau));
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),segments,.026,sides,false);
}

export function makeAccess(height, project) {
  const group=new THREE.Group();
  group.name="parking_access";
  const cube=new THREE.BoxGeometry(), leaf=new THREE.IcosahedronGeometry(1,0);
  const profiles=Array.from({length:9},(_,i)=>curvedBar((i-4)*.01));
  // From afar a picket is thinner than two pixels, so a quarter of its triangles draws the same line.
  const farProfiles=new Map(profiles.map((shape,i)=>[shape,curvedBar((i-4)*.01,6,3)])), pickets=[];
  const finish=new THREE.MeshStandardMaterial({roughness:.76});
  const transform=new THREE.Object3D();
  const batches=new Map();
  function place(shape,color,p,w,h,d,angle=0) {
    if(!batches.has(shape))batches.set(shape,[]);
    transform.position.copy(p);
    transform.scale.set(w,h,d);
    transform.rotation.set(0,angle,0);
    transform.updateMatrix();
    batches.get(shape).push([transform.matrix.clone(),color]);
  }
  function flush(parent) {
    for(const [shape,items] of batches){
      const mesh=new THREE.InstancedMesh(shape,finish,items.length);
      items.forEach(([matrix,color],i)=>{
        mesh.setMatrixAt(i,matrix);
        mesh.setColorAt(i,new THREE.Color(color));
      });
      parent.add(mesh);
      if(farProfiles.has(shape))pickets.push({mesh,near:shape,far:farProfiles.get(shape)});
    }
    batches.clear();
  }
  function section(a,b) {
    const length=a.distanceTo(b), dir=b.clone().sub(a).normalize();
    const side=new THREE.Vector3(-dir.z,0,dir.x);
    const angle=Math.atan2(-dir.z,dir.x);
    const point=(x,y,z=0)=>a.clone().addScaledVector(dir,x).addScaledVector(side,z).setY(y);
    return {length,dir,side,angle,point};
  }
  function fence(a,b) {
    const {length,angle,point}=section(a,b);
    const modules=Math.max(1,Math.round(length/4.3));
    const span=length/modules;
    for(let i=0;i<modules;i++){
      const start=i*span, green=span>2.6 ? span*.32 : 0;
      const bars=Math.max(2,Math.round((span-green)/.165));
      const pitch=(span-green)/bars;
      for(let j=0;j<bars;j++){
        const x=start+(j+.5)*pitch, y=height(point(x,0));
        const wave=Math.round(4+4*Math.cos(tau*(j+.5)/bars));
        place(profiles[wave],metal,point(x,y+.14),1,1,1,angle);
        place(cube,stone,point(x,y+.055),pitch+.006,.2,.19,angle);
        for(const h of [.21,1.72])place(cube,frame,point(x,y+h),pitch+.012,.045,.055,angle);
      }
      if(!green)continue;
      const cols=Math.ceil(green/.26), step=green/cols;
      for(let j=0;j<cols;j++){
        const x=start+span-green+(j+.5)*step, y=height(point(x,0));
        place(cube,0x365b42,point(x,y+.89),step+.01,1.81,.21,angle);
        for(let k=0;k<8;k++){
          const seed=i*73+j*17+k*31;
          place(leaf,[0x426942,0x71954b,0x537c49,0x90a962][seed%4],
            point(x+.05*Math.sin(seed),y+.13+k*.225),step*.95,.2+.06*Math.cos(seed),.24,angle);
        }
      }
    }
  }

  // Keep the two guardhouse fronts and all seven sheet openings clear.
  const nw=service(2118.08), notch=plan(1788.56,818.24);
  const perimeter=[front(89.12),plan(1792.88,89.12),notch,plan(2118.08,818.24),nw];
  for(let i=1;i<perimeter.length;i++)fence(perimeter[i-1],perimeter[i]);
  for(const [a,b] of [[89.12,527],[585.9,821],[863,870],[883,887],[926,1501.76]])fence(front(a),front(b));
  for(const [a,b] of [[187.4,1800],[1825,1841.7],[2023.6,2118.08]])fence(service(a),service(b));
  const perimeterGroup=new THREE.Group();
  perimeterGroup.name="garden_fence";
  flush(perimeterGroup);
  group.add(perimeterGroup);

  const sliders=[];
  // One sliding grille, shared by the car gates and the building doors: a frame with the fence's gently waved bars.
  function grille({point,angle},mid,width,base,height,offset) {
    for(const h of [.04,height-.04])place(cube,frame,point(mid,base+h,offset),width-.02,.085,.075,angle);
    for(const x of [mid-width/2+.04,mid+width/2-.04])
      place(cube,frame,point(x,base+height/2,offset),.08,height,.07,angle);
    const bars=Math.round(width/.16), waves=Math.max(1,Math.round(width/2.9));
    for(let j=1;j<bars;j++)
      place(profiles[Math.round(4+4*Math.cos(tau*waves*j/bars))],metal,point(mid-width/2+j*width/bars,base+.06,offset),1,(height-.12)/1.65,1,angle);
  }
  function gate(name,a,b,travel=0,leaves=1) {
    const line=section(a,b), {length,dir,angle,point}=line;
    const vehicle=travel!==0, span=length/leaves;
    for(const x of [0,length]){
      const base=height(point(x,0));
      place(cube,frame,point(x,base+.99),.12,1.98,.14,angle);
      place(cube,metal,point(x,base+1.99),.15,.045,.17,angle);
    }
    flush(perimeterGroup);
    for(let i=0;i<leaves;i++){
      const door=new THREE.Group();
      door.name=name+(leaves>1?"_"+(i+1):"");
      const mid=(i+.5)*span, y=height(point(mid,0));
      if(vehicle){
        grille(line,mid,span-.04,y+.2,1.62,.37);
        const distance=travel*(span+.08);
        sliders.push({door,dir,distance,rise:height(point(mid+distance,0))-y});
      }else{
        for(const h of [.23,1.77])place(cube,frame,point(mid,y+h),span-.06,.085,.085,angle);
        for(const x of [mid-span/2+.055,mid+span/2-.055])
          place(cube,frame,point(x,y+1),.08,1.57,.08,angle);
        const bars=Math.round(span/.12);
        for(let j=1;j<bars;j++)place(profiles[4],wood,point(i*span+j*span/bars,y+.25),1,.91,1,angle);
        place(cube,frame,point(mid+.25,y+1,.08),.045,.43,.06,angle);
      }
      flush(door);
      group.add(door);
    }
  }
  gate("pedestrian_exit",front(527),front(543));
  gate("parking_exit",front(543),front(585.9),1);
  gate("parking_entry",front(821),front(863),-1);
  gate("pedestrian_entry",front(870),front(883));
  gate("service_walk",service(1800),service(1825),0,2);
  // This leaf slides on the inner track, behind the pedestrian door beside it.
  gate("service_exit",service(1841.7),service(1921.2),-1);
  gate("service_entry",service(1959.3),service(2023.6),1);

  // Level floors on short plinths. Footprints and door sides follow ARQ-1;
  // roof levels and facade finishes are illustrative.
  function building(name,x1,y1,x2,y2,h,doors,booth=false) {
    const corners=[plan(x1,y1),plan(x2,y1),plan(x2,y2),plan(x1,y2)];
    const levels=corners.map(p=>height(p));
    const floor=Math.max(...levels)+.27, base=Math.min(...levels)-.05;
    const w=(x2-x1)/13.5,d=(y2-y1)/13.5;
    const center=plan((x1+x2)/2,(y1+y2)/2);
    const slab=(y,thickness,overhang,color)=>place(cube,color,center.clone().setY(y),w+overhang,thickness,d+overhang);
    slab((base+floor)/2,floor-base,0,0xb8b6a7);
    slab(floor+h,.15,.32,frame);
    slab(floor+h+.13,.14,.46,stone);
    slab(floor+h+.215,.035,.12,0xc9c6b5);
    const leaves=[];
    for(let face=0;face<4;face++){
      const line=section(corners[face],corners[(face+1)%4]), {length,point,angle}=line;
      const wall=(x,y,width,t,color,z=0,depth=.13)=>place(cube,color,point(x,floor+y,-z),width,t,depth,angle);
      const openings=doors.filter(([side])=>side===face).map(([,at,size])=>[at*length,size]);
      const bays=(start,end)=>{
        const width=end-start, x=(start+end)/2;
        if(width<=.01)return;
        if(booth && width>.65){
          wall(x,.41,width,.82,stone);
          wall(x,1.45,width,1.26,glass);
          wall(x,(h+2.08)/2,width,h-2.08,stone);
          for(let j=start+.07;j<end;j+=.95)wall(j,1.45,.065,1.28,frame,0,.16);
        }else{
          wall(x,h/2,width,h,stone);
          if(width>1.6)wall(x,h-.53,width-.4,.43,glass,.08,.04);
        }
      };
      let start=0;
      for(const [x,size] of openings){
        bays(start,x-size/2);
        wall(x,(h+2.18)/2,size,h-2.18,stone);
        wall(x,1.09,size,2.18,recess);
        // The door slides along the facade, towards its longer side, under a wall-mounted track.
        const distance=(x<length/2 ? 1 : -1)*(size+.06);
        wall(x+distance/2,2.13,size*2+.1,.07,frame,.15,.1);
        leaves.push([line,x,size,distance]);
        wall(x,2.26,size+.28,.085,frame,.23,.55);
        const rise=floor-height(point(x,0,-.4));
        const steps=Math.max(1,Math.ceil(rise/.18));
        for(let j=0;j<steps;j++){
          const t=rise*(1-j/steps);
          wall(x,t/2-rise,size+.16,t,0xb6b5a9,.23+j*.27,.28);
        }
        start=x+size/2;
      }
      bays(start,length);
    }
    const block=new THREE.Group();
    block.name=name;
    flush(block);group.add(block);
    leaves.forEach(([line,x,size,distance],i)=>{
      const door=new THREE.Group();door.name=name+"_door_"+(i+1);
      grille(line,x,size,floor+.03,2.06,-.15);
      flush(door);group.add(door);sliders.push({door,dir:line.dir,distance,rise:0});
    });
  }
  building("parking_booth",192,887,230,926,2.65,[[2,.32,.95]],true);
  building("service_booth",1921,1435,1959,1501,2.65,[[1,.42,.95]],true);
  building("registration",1769,843,1825,997,3,[[3,.12,.96]],true);
  building("stores",2030,843,2110,1043,3.35,[[3,.1,1],[3,.6,1]]);
  building("substation",2033,1195,2114,1294,3.45,[[3,.25,1.85]]);
  building("plant_room",2033,1295,2114,1404,3.45,[[3,.17,1.85]]);

  group.add(makeParking(project));
  // The three benches drawn on ARQ-1, 2.13 x 0.62 m: [center, angle of the long side on the sheet].
  for(const [x,y,turn] of [[1763,905.7,Math.PI/2],[2071.3,1092.6,2.168],[2076.35,1148.6,2.235]]){
    const reach=new THREE.Vector2(Math.cos(turn),Math.sin(turn)).multiplyScalar(1.065*13.5);
    const {length,angle,point}=section(plan(x-reach.x,y-reach.y),plan(x+reach.x,y+reach.y));
    const ground=at=>height(point(at,0))+walkTop, seat=Math.max(ground(0),ground(length))+.45;
    for(let j=0;j<5;j++)place(cube,wood,point(length/2,seat,(j-2)*.125),length,.045,.1,angle);
    for(const at of [.3,length-.3]){
      const foot=ground(at)-.03, top=seat-.06;
      place(cube,frame,point(at,top),.07,.07,.6,angle);
      for(const side of [-.24,.24])place(cube,frame,point(at,(foot+top)/2,side),.07,top-foot,.07,angle);
    }
  }
  const benches=new THREE.Group();benches.name="parking_benches";
  flush(benches);group.add(benches);
  // Trees and shrubs stay out of the driveways between the gates and the near traffic lane.
  const clearances=[[[108,496],[252,611]],[[108,805],[252,888]],[[1826,1497],[1921,1618]],[[1959,1497],[2038,1618]]]
    .map(corners=>new THREE.Box3().setFromPoints(corners.map(([x,y])=>plan(x,y))).expandByScalar(.85));
  const stripe=0xf6f2dd;
  function paint(points,h,name){
    const shape=new THREE.Shape(points.map(([x,y])=>{
      const p=plan(x,y);return new THREE.Vector2(p.x,p.z);
    }));
    const surface=new THREE.ShapeGeometry(shape).rotateX(Math.PI/2).translate(0,h,0);
    const mesh=new THREE.Mesh(project(surface),new THREE.MeshStandardMaterial({color:stripe,side:THREE.DoubleSide}));
    mesh.name=name;
    group.add(mesh);
  }
  const mark=(x,y,w,d)=>paint([[x,y],[x+w,y],[x+w,y+d],[x,y+d]],.075,"road_marking");
  for(let j=0;j<5;j++){
    mark(183,543+j*8,9,3.2);
    mark(181,823+j*8,9,3.2);
  }
  // Direction arrows align with the one-way circulation shown on the sheet.
  for(const [x,y,angle] of [[165,553,-2.74],[165,848,-.25],[1881,1520,Math.PI/2],[1991,1520,-Math.PI/2]]){
    const arrow=[[13,0],[2,-6],[2,-2],[-12,-2],[-12,2],[2,2],[2,6]];
    paint(arrow.map(([a,b])=>[x+a*Math.cos(angle)-b*Math.sin(angle),y+a*Math.sin(angle)+b*Math.cos(angle)]),.08,"direction");
  }
  return {
    group,
    doors: sliders.map(s=>s.door),
    detail(close){for(const {mesh,near,far} of pickets)mesh.geometry=close ? near : far;},
    blocksDriveway: p=>clearances.some(({min,max})=>p.x>min.x && p.x<max.x && p.z>min.z && p.z<max.z),
    update(seconds,reduced){
      for(const {door,dir,distance,rise} of sliders){
        const cycle=(seconds+(distance<0 ? 0 : 5))%22;
        const open=reduced ? 1 : THREE.MathUtils.smoothstep(cycle,1,9)-THREE.MathUtils.smoothstep(cycle,12,20);
        const travel=distance*open;
        door.position.copy(dir).multiplyScalar(travel);
        door.position.y=rise*open;
      }
    }
  };
}
