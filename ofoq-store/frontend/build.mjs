import * as esbuild from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await copyFile('index.html', 'dist/index.html');
await copyFile('theme.js', 'dist/theme.js');
const opts = {
  entryPoints: ['src/main.jsx'], bundle: true, outfile: 'dist/app.js', jsx: 'automatic', minify: true,
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'info',
  nodePaths: process.env.NODE_PATH ? [process.env.NODE_PATH] : [],
};
// esbuild names the extracted stylesheet after outfile: dist/app.css
if (process.argv.includes('--watch')) {
  await (await esbuild.context(opts)).watch();
} else {
  await esbuild.build(opts);
  // Single-file preview that opens directly in a browser (uses demo data).
  const [html, js, css, theme] = await Promise.all(['dist/index.html', 'dist/app.js', 'dist/app.css', 'dist/theme.js'].map((f) => readFile(f, 'utf8')));
  await writeFile('dist/preview.html', html
    .replace('<script src="/theme.js"></script>', () => `<script>${theme}</script>`)
    .replace('<link rel="stylesheet" href="/app.css">', () => `<style>${css}</style>`)
    .replace('<script src="/app.js" defer></script>', '')
    .replace('</body>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body>`));
}
