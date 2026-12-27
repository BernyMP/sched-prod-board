import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const appDir = path.join(root, 'app');
const distDir = path.join(root, 'dist');

const sha =
  process.env.BUILD_SHA?.trim() ||
  execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(appDir, distDir, { recursive: true });

const htmlPath = path.join(distDir, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8').replaceAll('__BUILD_SHA__', sha);
fs.writeFileSync(htmlPath, html, 'utf8');

console.log(`Built dist/ for sha ${sha}`);
