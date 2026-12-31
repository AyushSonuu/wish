import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const imageDirectory = path.join(root, 'images');
const musicDirectory = path.join(root, 'music');
const extensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const audioExtensions = new Set(['.mp3', '.m4a', '.ogg', '.wav', '.flac']);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const assetExtension = /\.(?:m?js|css|json|svg|ico|png|jpe?g|webp|gif|avif|woff2?|ttf|otf|eot|mp3|m4a|ogg|wav|flac|mp4|webm|wasm)(?:[?#]|$)/i;

function versionURL(url, version) {
  if (!url || url.startsWith('#') || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url) || !assetExtension.test(url)) return url;
  const hashIndex = url.indexOf('#');
  const fragment = hashIndex < 0 ? '' : url.slice(hashIndex);
  const withoutFragment = hashIndex < 0 ? url : url.slice(0, hashIndex);
  const queryIndex = withoutFragment.indexOf('?');
  const pathname = queryIndex < 0 ? withoutFragment : withoutFragment.slice(0, queryIndex);
  const query = new URLSearchParams(queryIndex < 0 ? '' : withoutFragment.slice(queryIndex + 1));
  query.set('v', version);
  return `${pathname}?${query}${fragment}`;
}

async function listPublishedFiles(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) result.push(...await listPublishedFiles(path.join(directory, entry.name), relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result;
}

async function versionPublishedAssets(output) {
  const published = (await listPublishedFiles(output)).sort();
  const githubSHA = process.env.GITHUB_SHA || '';
  let version;
  if (/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(githubSHA)) {
    version = githubSHA.toLowerCase();
  } else {
    const fingerprint = createHash('sha256');
    // Include the transform itself so changing the build also invalidates local releases.
    fingerprint.update(await readFile(fileURLToPath(import.meta.url)));
    for (const relative of published) {
      const contents = await readFile(path.join(output, relative));
      fingerprint.update(`\0${relative}\0${contents.length}\0`);
      fingerprint.update(contents);
    }
    version = fingerprint.digest('hex').slice(0, 20);
  }

  for (const relative of published) {
    const extension = path.posix.extname(relative).toLowerCase();
    if (!['.html', '.css', '.js', '.mjs'].includes(extension)) continue;
    const filename = path.join(output, relative);
    let source = await readFile(filename, 'utf8');
    if (extension === '.html') {
      source = source.replace(/(\b(?:src|href)\s*=\s*)(["'])([^"']*)\2/gi, (match, attribute, quote, url) => {
        const decoded = url.replace(/&amp;/g, '&');
        const updated = versionURL(decoded, version);
        return updated === decoded ? match : `${attribute}${quote}${updated.replace(/&/g, '&amp;')}${quote}`;
      });
    } else if (extension === '.css') {
      source = source.replace(/url\(\s*(?:(["'])(.*?)\1|([^'")]*))\s*\)/gi, (match, quote, quoted, bare) => {
        const url = (quote ? quoted : bare).trim();
        const updated = versionURL(url, version);
        return updated === url ? match : `url(${quote || ''}${updated}${quote || ''})`;
      });
      source = source.replace(/(@import\s+)(["'])([^"']+)\2/gi, (match, statement, quote, url) => `${statement}${quote}${versionURL(url, version)}${quote}`);
    } else {
      // This covers static/dynamic module imports and literal fetch/new URL dependencies.
      source = source.replace(/(["'])([^"'\\\r\n]+)\1/g, (match, quote, url) => {
        if (!/^(?:\.{1,2}\/|\/(?!\/))/.test(url)) return match;
        return `${quote}${versionURL(url, version)}${quote}`;
      });
    }
    await writeFile(filename, source);
  }

  const publishedManifest = {
    ...manifest,
    version,
    images: manifest.images.map((image) => ({ ...image, src: versionURL(image.src, version) })),
  };
  if (manifest.music) publishedManifest.music = { ...manifest.music, src: versionURL(manifest.music.src, version) };
  await writeFile(path.join(output, 'images', 'manifest.json'), `${JSON.stringify(publishedManifest, null, 2)}\n`);
  return version;
}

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
  const version = await versionPublishedAssets(output);
  await writeFile(path.join(output, '.nojekyll'), '');
  console.log(`Static website built in dist/ (release ${version})`);
}
