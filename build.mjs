// Collects only the files the game needs into dist/, ready for any static https host.
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
const three = 'node_modules/three/';
await mkdir('dist/lib/webxr', { recursive: true });
await cp('src', 'dist/src', { recursive: true });
for (const f of ['three.module.js', 'three.core.js']) await cp(three + 'build/' + f, 'dist/lib/' + f);
await cp(three + 'examples/jsm/webxr/VRButton.js', 'dist/lib/webxr/VRButton.js');
await cp(three + 'LICENSE', 'dist/lib/THREE-LICENSE.txt');
let html = await readFile('index.html', 'utf8');
html = html.replace(/<script type="importmap">.*<\/script>/, '<script type="importmap">{"imports":{"three":"./lib/three.module.js","three/addons/":"./lib/"}}</script>');
html = html.replace(/<script type="module">[\s\S]*?<\/script>/, '<script type="module" src="./src/main.js"></script>');
if (/node_modules|iwer/.test(html)) throw new Error('dist page still points at development files');
await writeFile('dist/index.html', html);
console.log((await readdir('dist', { recursive: true })).join('\n'));
