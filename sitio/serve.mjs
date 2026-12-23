import http from "node:http";
import {readFile} from "node:fs/promises";
const files=new Set(["index.html","study.css","story.js","gsap.min.js","viewer.js","access.js","blokey.js","camera.js","ground.js","streets.js","pavement.js","zoning.js","sections.json","mapas/cdmx.svg","mapas/coyoacan.svg","mapas/culhuacan.svg","mapas/predio.svg"]);
const mime={html:"text/html; charset=utf-8",css:"text/css",js:"text/javascript",json:"application/json",jpg:"image/jpeg",svg:"image/svg+xml",webp:"image/webp",png:"image/png",glb:"model/gltf-binary",wasm:"application/wasm",woff2:"font/woff2"};
http.createServer(async(req,res)=>{
 const path=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
 const file=/^modelo\/(maqueta|muebles|recorrido)\.glb$|^modelo\/luz(-[a-z]+)?\.webp$/.test(path)?"../"+path:/^engine\/([a-z]+\.(js|css|woff2)|three\/([a-z]+\/)?[A-Za-z_.]+\.(js|wasm))$/.test(path)?"../"+path.replace("engine/","engine/web/"):(files.has(path)||/^laminas\/page-\d{1,3}\.jpg$|^[a-z-]+\/[a-z0-9-]+\.(webp|png)$/.test(path))?path:null;
 if(!file){res.writeHead(404).end();return;}
 try{const bytes=await readFile(new URL(file,import.meta.url));res.writeHead(200,{"Content-Type":mime[file.split(".").pop()],"Content-Length":bytes.length}).end(bytes);}
 catch{res.writeHead(404).end();}
}).listen(Number(process.env.PORT||4173),"127.0.0.1",()=>console.log("http://127.0.0.1:4173"));
