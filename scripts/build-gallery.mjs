import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const imageDirectory = path.join(root, 'images');
const extensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

async function findImages(directory, prefix = '') {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...await findImages(path.join(directory, entry.name), relative));
    } else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) {
      found.push(relative);
    }
  }
  return found;
}

await mkdir(imageDirectory, { recursive: true });
const files = (await findImages(imageDirectory)).sort((a, b) => collator.compare(a, b) || a.localeCompare(b));
const images = files.map((file) => {
  const name = path.posix.parse(file).name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled memory';
  return {
    src: `images/${file.split('/').map(encodeURIComponent).join('/')}`,
    name,
    alt: name,
  };
});
await writeFile(path.join(imageDirectory, 'manifest.json'), `${JSON.stringify({ images }, null, 2)}\n`);
console.log(`Gallery ready: ${images.length} photo${images.length === 1 ? '' : 's'} in images/manifest.json`);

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
  await writeFile(path.join(output, '.nojekyll'), '');
  console.log('Static website built in dist/');
}
