import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const imageDirectory = path.join(root, 'images');
const musicDirectory = path.join(root, 'music');
const extensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const audioExtensions = new Set(['.mp3', '.m4a', '.ogg', '.wav', '.flac']);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

async function findFiles(directory, supported, prefix = '') {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...await findFiles(path.join(directory, entry.name), supported, relative));
    } else if (entry.isFile() && supported.has(path.extname(entry.name).toLowerCase())) {
      found.push(relative);
    }
  }
  return found;
}

await mkdir(imageDirectory, { recursive: true });
const sortFiles = (files) => files.sort((a, b) => collator.compare(a, b) || a.localeCompare(b));
const files = sortFiles(await findFiles(imageDirectory, extensions));
const images = files.map((file) => {
  const name = path.posix.parse(file).name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled memory';
  return {
    src: `images/${file.split('/').map(encodeURIComponent).join('/')}`,
    name,
    alt: name,
  };
});
const manifest = { images };
let hasMusicDirectory = false;
try {
  const songs = sortFiles(await findFiles(musicDirectory, audioExtensions));
  hasMusicDirectory = true;
  if (songs.length) {
    manifest.music = {
      src: `music/${songs[0].split('/').map(encodeURIComponent).join('/')}`,
      name: path.posix.parse(songs[0]).name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Your soundtrack',
    };
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await writeFile(path.join(imageDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Gallery ready: ${images.length} photo${images.length === 1 ? '' : 's'} in images/manifest.json`);
if (manifest.music) console.log(`Soundtrack ready: ${manifest.music.name}`);

if (process.argv.includes('--build')) {
  const output = path.join(root, 'dist');
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  // Publish only the site, keeping tooling and repository files out of the artifact.
  for (const entry of ['index.html', 'favicon.svg', 'css', 'js', 'images']) {
    await cp(path.join(root, entry), path.join(output, entry), {
      recursive: true,
      filter: (source) => !path.basename(source).startsWith('.'),
    });
  }
  if (hasMusicDirectory) {
    await cp(musicDirectory, path.join(output, 'music'), {
      recursive: true,
      filter: (source) => !path.basename(source).startsWith('.') && path.extname(source).toLowerCase() !== '.md',
    });
  }
  await writeFile(path.join(output, '.nojekyll'), '');
  console.log('Static website built in dist/');
}
