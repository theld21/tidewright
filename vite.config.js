import { defineConfig } from 'vite';
import { Parser } from 'acorn';
import MagicString from 'magic-string';

// Strip comments / indentation / blank lines from GLSL held in JS template literals.
// The game keeps every shader as a template string full of explanatory comments; the minifier cannot touch string
// contents, so without this ~40 % of the shipped bytes would be GLSL comments. Line structure is kept (preprocessor
// directives and #include need their own lines) and text next to ${…} interpolations is never trimmed.
function glslMinify() {
  const isGLSL = (t) => /\b(void\s+main|uniform\s|vec[234]\(|#include\s*<)/.test(t);
  function minifyQuasi(raw, first, last) {
    const lines = raw.split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      let l = lines[i];
      const endsLine = i < lines.length - 1 || last;
      const c = l.indexOf('//');
      if (c >= 0) l = l.slice(0, c);
      if (i > 0) l = l.replace(/^\s+/, '');
      if (endsLine) l = l.replace(/\s+$/, '');
      l = l.replace(/[ \t]{2,}/g, ' ');
      if (l === '' && i > 0 && i < lines.length - 1) continue;   // blank line in the middle
      out.push(l);
    }
    return out.join('\n');
  }
  return {
    name: 'glsl-template-minify',
    apply: 'build',
    transform(code, id) {
      if (!/\/src\/modules\/.*\.js$/.test(id)) return null;
      const ast = Parser.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
      const ms = new MagicString(code);
      let n = 0;
      (function walk(node) {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'TemplateLiteral') {
          const q = node.quasis;
          const raws = q.map((x) => x.value.raw);
          const all = raws.join('');
          const safe = isGLSL(all) && !/\\|\/\*/.test(all) &&
            // a // comment must never run into an interpolation (it would comment out code after it)
            raws.every((r, i) => i === raws.length - 1 || r.slice(r.lastIndexOf('\n') + 1).indexOf('//') < 0);
          if (safe) {
            q.forEach((x, i) => {
              const m = minifyQuasi(x.value.raw, i === 0, i === q.length - 1);
              if (m !== x.value.raw) { ms.overwrite(x.start, x.end, m); n++; }
            });
          }
        }
        for (const k in node) {
          const v = node[k];
          if (k === 'type' || k === 'start' || k === 'end') continue;
          if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v);
        }
      })(ast);
      if (!n) return null;
      return { code: ms.toString(), map: ms.generateMap({ hires: true }) };
    },
  };
}

export default defineConfig({
  root: 'app',                 // repo-root index.html is the untouched original single-file game
  plugins: [glslMinify()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    reportCompressedSize: true,
    sourcemap: false,
  },
});
