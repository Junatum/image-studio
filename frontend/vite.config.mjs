// SPDX-License-Identifier: GPL-3.0-or-later
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

// Build tools may transform the app, but must not become browser dependencies.
export function verifyBrowserModules(bundle){
 for(const output of Object.values(bundle)){
  if(output.type!=='chunk')continue;
  for(const id of Object.keys(output.modules)){
   const path=id.replaceAll('\\','/');
   const dependency=path.split('/node_modules/').at(-1);
   if(dependency!==path)assert(dependency.startsWith('preact/'),`Unreviewed bundled browser dependency: ${id}`);
  }
 }
}
export default {
 base:'./',publicDir:false,oxc:{jsx:{runtime:'automatic',importSource:'preact'}},
 plugins:[{name:'review-browser-dependencies',apply:'build',generateBundle(_options,bundle){verifyBrowserModules(bundle);}}],
 build:{target:'es2022',outDir:'../bundle',emptyOutDir:true,modulePreload:false,minify:false,cssMinify:false,
  lib:{entry:fileURLToPath(new URL('./main.tsx',import.meta.url)),formats:['es'],fileName:()=> 'editor.js'},
  rolldownOptions:{output:{codeSplitting:false,comments:{legal:true}}}}
};
