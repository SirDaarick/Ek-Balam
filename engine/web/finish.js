// Finishes for architectural models: textures drawn on the GPU when the page opens (nothing to download), laid out in metres from the
// position of each surface, so no model needs texture coordinates of its own. Light baked in Blender replaces the flat ambient light.
import * as THREE from "three";

// Each tile returns vec3(tone, height, roughness) for p in 0..1; tone 1 leaves the finish's colour as it is. Everything repeats at the edges.
const tiles = {
  plaster: [2, .5, "float n=fbm(p,24.); return vec3(.97+.06*fbm(p,5.), n, .86+.12*n);"],
  paint: [2, .15, "float n=fbm(p,40.); return vec3(.985+.03*n, n, .9);"],
  stone: [2.4, 1.6, `vec4 b=bond(p,vec2(2.,4.),.5,.0022); float vein=fbm(p*vec2(1.,1.)+vec2(0.,b.y),vec2(5.,46.)), pit=smoothstep(.70,.80,fbm(p+b.y,vec2(30.,90.)));
    return vec3(mix(.62,(.88+.16*b.y)*(.86+.28*vein)*(1.-.16*pit),b.x), b.x*(.8+.2*vein-.35*pit), .62+.25*vein);`],
  panel: [2.4, 2.2, `vec4 b=bond(p,vec2(2.,1.),0.,.0028); float n=fbm(p,60.); return vec3(mix(.35,.94+.12*b.y+.05*n,b.x), b.x+.03*n, mix(.9,.42+.12*n,b.x));`],
  tile: [2.4, .7, `vec4 b=bond(p,vec2(2.,4.),0.,.0012); float n=fbm(p+b.y,7.), s=fbm(p+b.y,60.); return vec3(mix(.66,(.93+.1*b.y)*(.9+.17*n+.05*s),b.x), b.x+.02*s, mix(.8,.24+.16*n,b.x));`],
  wood: [1.2, .5, `float board=floor(p.x*8.), k=hash(vec2(board,3.)), g=fbm(p+vec2(0.,k),vec2(90.,3.)), w=fbm(p+vec2(k,k),vec2(16.,2.)); float gap=smoothstep(0.,.0022,abs(fract(p.x*8.+.5)-.5)/8.);
    return vec3(mix(.55,(.84+.22*k)*(.76+.3*w+.18*g),gap), gap*(.8+.2*g), .48+.25*g);`],
  grain: [1, .3, "float g=fbm(p,vec2(80.,3.)), w=fbm(p,vec2(9.,2.)); return vec3(.76+.3*w+.18*g, g, .45+.25*g);"],
  cloth: [.4, 1, `vec2 q=p*90.; float a=step(.5,fract((floor(q.x)+floor(q.y))*.5)), t=mix(abs(sin(q.x*3.14159)),abs(sin(q.y*3.14159)),a); return vec3(.82+.2*t+.1*fbm(p,12.), t, .95);`],
  // Rolls of one metre, each with its own tone, so a large roof reads as laid by hand.
  membrane: [6, 1, "vec4 b=bond(p,vec2(6.,1.),0.,.007); float n=fbm(p,120.), w=fbm(p,5.); return vec3((.7+.26*b.y+.3*w+.12*n)*mix(.55,1.,b.x), n*.3+.7*b.x, .93);"],
  concrete: [3, .8, "vec4 b=bond(p,vec2(2.,2.),0.,.0022); float n=fbm(p,60.), w=fbm(p,5.); return vec3(mix(.72,.86+.16*w+.1*n,b.x), b.x*.8+.2*n, .82+.12*n);"],
  asphalt: [2, 1, "float n=fbm(p,120.), w=fbm(p,4.); return vec3(.74+.36*n+.16*w, n, .95);"],
  grass: [4, 1.6, "float n=fbm(p,vec2(150.,110.)), w=fbm(p,9.), v=fbm(p,3.); return vec3(.5+.52*n+.3*w+.18*v, n, 1.);"],
  metal: [1, .1, "float n=fbm(p,vec2(4.,160.)); return vec3(.95+.1*n, n, .34+.14*n);"],
};
// Finish of the model -> tile, sheen and bump. A project can add its own, or use a picture: { image: "brick.webp", metres: 2 }.
export const finishes = {
  muro: ["plaster"], plafon: ["paint"], piso: ["tile"], piedra_base: ["stone"], fachada: ["panel"], ladrillo: ["wood"], losa: ["concrete"], techo: ["membrane"],
  madera: ["wood"], roble: ["grain"], tela: ["cloth"], azul: ["cloth"], terracota: ["cloth"], mostaza: ["cloth"], arena: ["cloth"], verde: ["cloth"], gris: ["cloth"],
  piedra: ["paint"], blanco: ["paint"], celosia: ["paint"], metal: ["metal"], acero: ["metal"], oscuro: ["metal"],
  concreto: ["concrete"], asfalto: ["asphalt"], pasto: ["grass"],
};
const shine = { acero: .85, metal: .35, oscuro: .2 };

const noise = `
  float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float value(vec2 p, vec2 per){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(mod(i,per)),hash(mod(i+vec2(1.,0.),per)),f.x),mix(hash(mod(i+vec2(0.,1.),per)),hash(mod(i+1.,per)),f.x),f.y); }
  float fbm(vec2 p, vec2 per){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*value(p*per+float(i)*17.,per); per*=2.; a*=.5; } return s/.9375; }
  float fbm(vec2 p, float per){ return fbm(p,vec2(per)); }
  // Slabs: x 0 in the joint and 1 on the slab, y a random number per slab.
  vec4 bond(vec2 p, vec2 n, float shift, float joint){ vec2 q=p*n; float row=floor(q.y); q.x+=shift*mod(row,2.); vec2 id=mod(floor(q),n), e=.5-abs(fract(q)-.5); e/=n;
    return vec4(smoothstep(joint*.4,joint,min(e.x,e.y)),hash(id+7.),id); }`;

const makeTiles = () => {
  const made = new Map(), loader = new THREE.TextureLoader();
  let scene, camera, quad;
  const setup = texture => Object.assign(texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
  return (gl, name, size) => {
    if (made.has(name)) return made.get(name);
    if (!tiles[name]) { const texture = setup(loader.load(name)); texture.colorSpace = THREE.SRGBColorSpace; made.set(name, texture); return texture; }
    if (!scene) {
      scene = new THREE.Scene(); camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
    }
    const [metres, bump, body] = tiles[name];
    const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    setup(target.texture);
    // Red and green tilt the surface, blue is the tone (half = unchanged), alpha the roughness.
    quad.material = new THREE.ShaderMaterial({ depthTest: false, blending: THREE.NoBlending,
      vertexShader: "varying vec2 at; void main(){ at=uv; gl_Position=vec4(position.xy,0.,1.); }",
      fragmentShader: `varying vec2 at; ${noise} vec3 finish(vec2 p){ ${body} }
        void main(){ float e=1./${size}.; vec3 c=finish(at); vec2 d=vec2(finish(at+vec2(e,0.)).y,finish(at+vec2(0.,e)).y)-c.y;
          d*=${(bump * .0022 * size / metres).toFixed(4)}; gl_FragColor=vec4(clamp(.5-.5*d,0.,1.),c.x*.5,c.z); }` });
    const before = gl.getRenderTarget(), clipping = gl.localClippingEnabled;
    gl.setRenderTarget(target); gl.render(scene, camera); gl.setRenderTarget(before); gl.localClippingEnabled = clipping;
    quad.material.dispose();
    made.set(name, target.texture);
    return target.texture;
  };
};

// Shared by every finish, so one assignment changes the whole model: exposure of the picture, how far shade is lifted (floor plans), and
// the light the sky sends.
export const light = { exposure: { value: 1 }, lift: { value: 1 }, sky: { value: new THREE.Color(1.5, 1.5, 1.5) } };

// Clones keep the shader changes of the material they come from, which Material.clone() forgets; `patch` adds one more.
export function derive(material, props = {}, patch, key = "") {
  const copy = Object.assign(material.clone(), props), first = material.onBeforeCompile, name = material.customProgramCacheKey();
  copy.userData = material.userData;
  copy.onBeforeCompile = function (shader, gl) { first.call(this, shader, gl); patch?.(shader); };
  copy.customProgramCacheKey = () => name + key;
  return copy;
}

const vertexParts = `
  varying vec3 finishAt; varying vec3 finishN; varying vec3 finishT; varying vec3 finishB;
  #ifdef LIGHT_MAP
    centroid varying vec2 finishLightUv;
  #endif
  #ifdef FINISH_WORLD
    uniform mat4 finishFrame;
  #endif
`;
const fragmentParts = `
  varying vec3 finishAt; varying vec3 finishN; varying vec3 finishT; varying vec3 finishB;
  uniform sampler2D finishTile; uniform float finishSize; uniform vec3 finishSky; uniform float finishExposure; uniform float finishLift; uniform vec3 finishGlow;
  #ifdef LIGHT_MAP
    centroid varying vec2 finishLightUv; uniform sampler2D finishLight;
  #endif
  #ifdef LIGHT_GROUND
    uniform sampler2D finishLight; uniform float finishReach;
  #endif
  #ifdef FINISH_HOLE
    uniform sampler2D finishHole; uniform float finishOpen;
  #endif
  vec4 finishTexel(out vec2 tilt){
    vec3 dx=dFdx(finishAt), dy=dFdy(finishAt), n=abs(finishN); vec2 uv, gx, gy;
    #ifdef FINISH_BOX
      if(n.y>=n.x && n.y>=n.z){ uv=finishAt.xz; gx=dx.xz; gy=dy.xz; } else if(n.x>=n.z){ uv=finishAt.zy; gx=dx.zy; gy=dy.zy; } else { uv=finishAt.xy; gx=dx.xy; gy=dy.xy; }
    #else
      if(n.y>.5){ uv=finishAt.xz; gx=dx.xz; gy=dy.xz; }
      else { vec2 t=normalize(vec2(-finishN.z,finishN.x)); uv=vec2(dot(finishAt.xz,t),finishAt.y); gx=vec2(dot(dx.xz,t),dx.y); gy=vec2(dot(dy.xz,t),dy.y); }
    #endif
    vec4 c=textureGrad(finishTile,uv/finishSize,gx/finishSize,gy/finishSize);
    // A slow drift over several metres hides the repetition.
    float drift=textureGrad(finishTile,uv.yx/(finishSize*7.3),gx.yx/(finishSize*7.3),gy.yx/(finishSize*7.3)).b;
    #ifdef FINISH_IMAGE
      tilt=vec2(0.); return vec4(c.rgb,.8);
    #else
      tilt=2.*c.rg-1.; return vec4(vec3(c.b*2.*(1.+(drift*2.-1.)*FINISH_DRIFT)),c.a);
    #endif
  }
`;

export function makeFinisher(gl, { size = 1024, environment, custom = {}, hole } = {}) {
  const tileOf = makeTiles(), all = { ...finishes, ...custom }, none = new THREE.DataTexture(new Uint8Array([128, 128, 128, 200]), 1, 1);
  none.needsUpdate = true;
  /** Turns a MeshStandardMaterial into a finish.
   * `lit` says where its baked light is: "map" (texture coordinates into `map`), "vertex" (vertex colours, half of the light),
   * "copy" (one colour per copy of a repeated piece), "ground" (`map` seen from above, `reach` metres to each side) or nothing.
   * `box` projects from the nearest of three axes, for furniture. `glow` is the light of pieces without any baked light. */
  return function dress(material, finish, { lit, map, reach = 88, box = false, glow, open } = {}) {
    const [name, metres] = all[finish]?.image ? [all[finish].image, all[finish].metres ?? 1] : [all[finish]?.[0], tiles[all[finish]?.[0]]?.[0] ?? 1];
    const image = Boolean(all[finish]?.image), glass = material.transparent;
    material.envMap = environment ?? null;
    material.envMapIntensity = glass ? 1 : .55;
    if (glass) material.forceSinglePass = true;   // two passes would prepare the material again on every frame
    material.metalness = shine[finish] ?? 0;
    if (lit === "vertex") material.vertexColors = true;
    if (image) material.color.set(0xffffff);
    const defines = [lit === "map" && "LIGHT_MAP", lit === "ground" && "LIGHT_GROUND", (lit === "vertex" || lit === "copy") && "LIGHT_COLOR", lit === "vertex" && "LIGHT_HALF", box && "FINISH_BOX", image && "FINISH_IMAGE",
      !name && "FINISH_PLAIN", finish === "plafon" && "FINISH_LAMP", glass && "FINISH_GLASS", hole && lit === "ground" && "FINISH_HOLE", name === "grass" ? "FINISH_DRIFT 1.6" : name === "tile" || name === "panel" ? "FINISH_DRIFT .25" : "FINISH_DRIFT .5"].filter(Boolean).map(d => `#define ${d}\n`).join("");
    const before = material.onBeforeCompile, name0 = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      before.call(this, shader, renderer);
      Object.assign(shader.uniforms, { finishTile: { value: name ? tileOf(gl, name, size) : none }, finishSize: { value: metres }, finishLight: { value: map ?? none }, finishReach: { value: reach },
        finishSky: light.sky, finishExposure: light.exposure, finishLift: light.lift, finishGlow: { value: new THREE.Color().setScalar(glow ?? 1) }, finishHole: { value: hole ?? none }, finishOpen: open ?? { value: 0 } });
      shader.vertexShader = defines + vertexParts + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        finishAt=position; finishN=normal;
        vec3 finishAcross=abs(normal.y)>.5 ? vec3(1.,0.,0.) : normalize(vec3(-normal.z,0.,normal.x));
        finishT=normalMatrix*finishAcross; finishB=normalMatrix*cross(finishAcross,normal);
        #ifdef LIGHT_MAP
          finishLightUv=uv;
        #endif`);
      shader.fragmentShader = defines + fragmentParts + shader.fragmentShader
        .replace("#include <color_fragment>", `
          #ifdef FINISH_HOLE
            if(finishOpen>.5 && texture2D(finishHole,finishAt.xz/(2.*finishReach)+.5).r>.5) discard;
          #endif
          vec2 finishTilt=vec2(0.); float finishRough=roughness;
          #ifndef FINISH_PLAIN
            vec4 finishC=finishTexel(finishTilt); diffuseColor.rgb*=finishC.rgb; finishRough=finishC.a;
          #endif`)
        // Ceilings give the soft light the rooms were baked with, through small round lamps every 2.4 m.
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          #ifdef FINISH_LAMP
            if(finishN.y<-.5){ vec2 lamp=(fract(finishAt.xz/2.4)-.5)*2.4; float d=length(lamp), w=fwidth(d)+.002;
              totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.96,.89)*.17+vec3(1.,.93,.8)*(1.2*(1.-smoothstep(.055-w,.055+w,d))+.05*exp(-d*7.)); }
          #endif`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=finishRough;")
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          #if !defined(FINISH_BOX) && !defined(FINISH_PLAIN)
            normal=normalize(normal+faceDirection*(finishT*finishTilt.x+finishB*finishTilt.y));
          #endif`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          vec3 baked=finishGlow;
          #ifdef LIGHT_MAP
            baked=texture2D(finishLight,finishLightUv).rgb*2.;
          #endif
          #ifdef LIGHT_GROUND
            baked=texture2D(finishLight,finishAt.xz/(2.*finishReach)+.5).rgb*2.;
            { vec2 far=abs(finishAt.xz)/finishReach; baked=mix(baked,vec3(1.),smoothstep(.9,1.,max(far.x,far.y))); }
          #endif
          #ifdef LIGHT_COLOR
            baked=vColor.rgb;
            #ifdef LIGHT_HALF
              baked*=2.;
              // A face without any light is buried in a wall and only shows through hairline gaps between pieces, as dashed black lines.
              baked=mix(vec3(.8),baked,smoothstep(.02,.1,baked.g));
            #endif
          #endif
          baked=pow(max(baked,vec3(.03)),vec3(finishLift));
          irradiance=finishSky*baked;
          #ifdef USE_ENVMAP
            iblIrradiance=vec3(0.);
            #ifndef FINISH_GLASS
              radiance*=min(1.,dot(baked,vec3(.4)));
            #endif
          #endif`)
        // The picture is exposed here, not in the renderer, so the drawn parts of the page (white sky, plans, labels) keep their exact colours.
        .replace("#include <tonemapping_fragment>", `
          gl_FragColor.rgb*=finishExposure;
          { vec3 c=gl_FragColor.rgb; gl_FragColor.rgb=mix(c,.72+.28*(1.-exp(-(c-.72)/.28)),step(.72,c)); }`);
    };
    material.customProgramCacheKey = () => "finish " + defines + (name ?? "") + name0;
    return material;
  };
}

// A clear sky to look at and to reflect: one dome drawn by formula.
const skyColours = `
  vec3 skyAt(vec3 d, vec3 sun){ float h=max(d.y,0.), s=max(dot(d,sun),0.);
    vec3 c=mix(vec3(.80,.88,.95),vec3(.20,.42,.74),pow(h,.52)); c+=vec3(1.,.82,.58)*(.22*pow(s,8.)+.5*pow(s,90.)); return d.y<0. ? mix(vec3(.80,.88,.95),vec3(.40,.40,.37),smoothstep(0.,-.12,d.y)) : c; }
  float cloudNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1.,0.),vec2(127.1,311.7)),dot(i+vec2(0.,1.),vec2(127.1,311.7)),dot(i+1.,vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
  float clouds(vec3 d){ if(d.y<.02) return 0.; vec2 p=d.xz/(d.y+.16)*1.5; float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*cloudNoise(p); p=p*2.1+3.7; a*=.5; } return smoothstep(.5,.86,s)*smoothstep(.02,.22,d.y); }`;
export function makeSky(sun, radius = 900) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: sun.clone().normalize() } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 dir; void main(){ dir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      varying vec3 dir; uniform vec3 sun; ${skyColours}
      void main(){
        #include <logdepthbuf_fragment>
        vec3 d=normalize(dir); gl_FragColor=vec4(mix(skyAt(d,sun),vec3(.97),clouds(d)*.75),1.);
        #include <colorspace_fragment>
      }` }));
  dome.renderOrder = -10; dome.frustumCulled = false; dome.name = "sky";
  return dome;
}
/** What glass, metal and polished floors reflect. */
export function skyReflection(gl, sun) {
  const scene = new THREE.Scene(), maker = new THREE.PMREMGenerator(gl);
  scene.add(makeSky(sun, 10));
  const { texture } = maker.fromScene(scene, .02, .1, 50);
  maker.dispose();
  return texture;
}

/** Baked light written by engine/blender: half of the light, sRGB, laid out for glTF coordinates. */
export async function loadLight(url) {
  const map = await new THREE.TextureLoader().loadAsync(url);
  // Without smaller copies: they would mix the light of neighbouring faces, and light this soft does not need them.
  return Object.assign(map, { flipY: false, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter });
}
