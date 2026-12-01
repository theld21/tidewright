// Build a single self-contained HTML (JS inlined) from dist/ — for opening the game straight from disk (file://)
// without a server. Usage: npm run build:single  ->  dist-single/tidewright.html
import fs from 'node:fs';
import path from 'node:path';
const dist = path.resolve('dist');
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html.replace(/<script type="module" crossorigin src="\/?(assets\/[^"]+\.js)"><\/script>/g, (m, f) => {
  const js = fs.readFileSync(path.join(dist, f), 'utf8').replace(/<\/script/gi, '<\\/script');
  return '<script type="module">' + js + '</script>';
});
html = html.replace(/<link rel="modulepreload"[^>]*>/g, '');
if (/src="\/assets\//.test(html)) throw new Error('an asset was not inlined');
fs.mkdirSync('dist-single', { recursive: true });
fs.writeFileSync('dist-single/tidewright.html', html);
console.log('dist-single/tidewright.html', (html.length / 1024).toFixed(0) + ' KB');
