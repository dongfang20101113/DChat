// Optional vendor refresh. NODE_PATH can point at an isolated npm install.
// npm install --prefix <temp> --ignore-scripts three@0.160.1 esbuild@0.25.12
const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild');
const three=path.resolve(path.dirname(require.resolve('three')),'..');
const version=JSON.parse(fs.readFileSync(path.join(three,'package.json'),'utf8')).version;
if(version!=='0.160.1'||esbuild.version!=='0.25.12')throw Error('Unexpected vendor version');
const license=fs.readFileSync(path.join(three,'LICENSE'),'utf8');
const result=esbuild.buildSync({
  entryPoints:[path.join(__dirname,'arena-deps.mjs')],
  nodePaths:[path.dirname(three)],
  bundle:true,format:'esm',minify:true,write:false
});
const header='/* three '+version+' | esbuild '+esbuild.version+'\n'+license+'*/\n';
fs.writeFileSync(path.join(__dirname,'../web/arena/engine.js'),header+result.outputFiles[0].text);
