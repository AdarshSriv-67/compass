import sharp from 'sharp';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await mkdir(here('../public/icons/'), { recursive: true });

const iconBuf = await readFile(here('./icon-source.svg'));
const maskBuf = await readFile(here('./maskable-source.svg'));

const jobs = [
  [iconBuf, 192, 'icon-192.png'],
  [iconBuf, 512, 'icon-512.png'],
  [maskBuf, 192, 'maskable-192.png'],
  [maskBuf, 512, 'maskable-512.png'],
  [iconBuf, 180, 'apple-touch-icon.png'],
];

for (const [buf, size, name] of jobs) {
  await sharp(buf, { density: 384 }).resize(size, size).png().toFile(here(`../public/icons/${name}`));
  console.log('wrote', name, size);
}
