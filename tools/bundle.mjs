// Makes one self-contained page in dist/ (used for the hosted preview). Needs: npx esbuild
import { execSync } from 'node:child_process'; import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
execSync('npx --yes esbuild@0.28.0 public/js/app.js --bundle --format=iife --charset=utf8 --outfile=dist/app.js', { stdio: 'inherit' });
const html = readFileSync('public/index.html', 'utf8'), css = readFileSync('public/css/style.css', 'utf8'), js = readFileSync('dist/app.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const body = html.split('<!--app-->')[1].split('<!--/app-->')[0], font = /<link rel="stylesheet" href="https:\/\/fonts[^>]+>/.exec(html)[0];
writeFileSync('dist/room-studio.html', `<title>Room Studio</title>
<meta name="claude:search" content="Room Studio, a room visualizer for shoppers. You take or upload a photo of your room, mark a door for scale, add a product photo such as a sofa, TV or AC, and see it in the room at its real size with a before and after slider. It can also show something you own moved to another spot. Yellow measuring-tape look with an example drawing room.">
<meta name="claude:viewport-fit-sides" content="cover">
${font}
<style>
${css}</style>
${body}
<script>
${js}</script>
`);
