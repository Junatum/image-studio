// SPDX-License-Identifier: GPL-3.0-or-later
import {statSync,createReadStream,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const dist=join(fileURLToPath(new URL('..',import.meta.url)),'dist');
export function createStudioServer(directory=dist){
 const base=realpathSync(directory);const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.json':'application/json; charset=utf-8','.gz':'application/gzip'};
 return createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`);
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
  try{const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);const target=realpathSync(resolve(base,'.'+(path==='/'?'/index.html':path)));
   if(!target.startsWith(base+sep)||!statSync(target).isFile())throw new Error('invalid path');
   res.setHeader('Content-Type',mime[extname(target)]||'text/plain; charset=utf-8');res.setHeader('Content-Length',statSync(target).size);
   if(req.method==='HEAD')res.end();else createReadStream(target).on('error',()=>res.destroy()).pipe(res);
  }catch{res.writeHead(404).end();}
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.IMAGE_STUDIO_PORT||8080);
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid IMAGE_STUDIO_PORT');
 createStudioServer().listen(port,'127.0.0.1',()=>console.log(`Image Studio: http://127.0.0.1:${port}/`));
}
