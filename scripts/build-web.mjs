// Build a static site with the same renderer and example used in the browser.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

process.env.MOODBOARD_LANG = 'en';
const { creativeBriefHtml } = await import('../public/creative-brief.js');
const source = 'public/night-shift';
const board = JSON.parse(fs.readFileSync(join(source, 'example.json'), 'utf8'));
const images = new Map();
for (const asset of board.assets) {
  if (!/^[a-z]+$/i.test(asset.name) || asset.originalPath || asset.source) {
    throw new Error('Use only the bundled example images.');
  }
  const bytes = fs.readFileSync(join(source, asset.name.toLowerCase() + '.jpg'));
  if (createHash('sha256').update(bytes).digest('hex') !== asset.id) {
    throw new Error('Example image has changed: ' + asset.name);
  }
  images.set(asset.id, 'data:image/jpeg;base64,' + bytes.toString('base64'));
}
const out = process.argv[2] || 'dist';
fs.mkdirSync(out, { recursive: true });
fs.cpSync('public', out, { recursive: true });
fs.writeFileSync(join(out, 'brief.html'), creativeBriefHtml(board, undefined, images));
fs.copyFileSync('docs/tour.mp4', join(out, 'tour.mp4'));
fs.copyFileSync('LICENSE', join(out, 'LICENSE'));
