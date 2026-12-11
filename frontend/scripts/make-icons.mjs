// Builds the PNG app icons in public/ from public/favicon.svg
import sharp from 'sharp';
import fs from 'node:fs';
const svg = fs.readFileSync('public/favicon.svg');
const out = [['pwa-192.png', 192], ['pwa-512.png', 512], ['apple-touch-icon.png', 180]];
for (const [name, size] of out) await sharp(svg).resize(size, size).png().toFile(`public/${name}`);
// maskable: icon at 80% on a full-bleed background
const inner = await sharp(svg).resize(410, 410).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#1a4a68' } })
  .composite([{ input: inner, gravity: 'center' }]).png().toFile('public/pwa-maskable-512.png');
console.log('icons written');
