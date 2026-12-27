// 依存なしで1つの HTML にまとめる → dist/mahjong.html（ダブルクリックで開ける）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const done = new Map(), out = [];
function add(file) {
  if (done.has(file)) return done.get(file);
  const name = 'm_' + relative(root, file).replace(/\W/g, '_');
  done.set(file, name);
  const names = [];
  const code = readFileSync(file, 'utf8')
    .replace(/^import \{([^}]*)\} from '([^']+)';$/gm, (_, list, from) => `const {${list}} = ${add(resolve(dirname(file), from))};`)
    .replace(/^export (const|function|class) (\w+)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  if (/^(import|export) /m.test(code)) throw new Error(`未対応の import/export: ${file}`);
  out.push(`// ---- ${relative(root, file)} ----\nconst ${name} = (() => {\n${code}\nreturn { ${names.join(', ')} };\n})();`);
  return name;
}
add(resolve(root, 'src/ui/app.js'));
const css = readFileSync(resolve(root, 'src/ui/style.css'), 'utf8');
const html = readFileSync(resolve(root, 'index.html'), 'utf8')
  .replace('<link rel="stylesheet" href="src/ui/style.css">', () => `<style>\n${css}</style>`)
  .replace('<script type="module" src="src/ui/app.js"></script>', () => `<script type="module">\n${out.join('\n')}\n</script>`);
mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/mahjong.html'), html);
console.log('dist/mahjong.html', html.length, 'bytes');
