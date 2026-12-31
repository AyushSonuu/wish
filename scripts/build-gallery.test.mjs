import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

const execute = promisify(execFile);

async function fixture(context) {
  const root = await mkdtemp(path.join(tmpdir(), 'wish-release-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const folder of ['scripts', 'css/fonts', 'js/vendor', 'images/family', 'music']) await mkdir(path.join(root, folder), { recursive: true });
  await copyFile(new URL('./build-gallery.mjs', import.meta.url), path.join(root, 'scripts/build-gallery.mjs'));
  const files = {
    'index.html': `<link href="./favicon.svg"><link href="./css/style.css?theme=dark&amp;v=old#sheet"><script src="./js/vendor/gsap.min.js"></script><script type="module" src="./js/app.js"></script><a href="#memory">Memory</a><script src="https://cdn.example/external.js"></script>`,
    'favicon.svg': '<svg/>',
    'css/style.css': `@import url('./fonts.css'); @import "./extra.css"; .photo{background:url('../images/family/Happy%20New%20Year%E2%80%99s.PNG')} .external{background:url(https://example.com/photo.png)} .inline{background:url("data:image/svg+xml;base64,AA==")}`,
    'css/fonts.css': `@font-face{src:url('./fonts/font.woff2?weight=400#font')}`,
    'css/extra.css': '.memory{color:lime}',
    'css/fonts/font.woff2': 'font-fixture',
    'js/app.js': [
      `import { memory } from './ascii-renderer.js';`,
      `import './soundtrack.js?v=old';`,
      `const manifest = fetch(new URL('../images/manifest.json', import.meta.url));`,
      `const module = import('./dynamic.js');`,
      `const remote = 'https://example.com/remote.js';`,
    ].join(String.fromCharCode(10)),
    'js/ascii-renderer.js': 'export const memory = true;',
    'js/soundtrack.js': 'export const music = true;',
    'js/dynamic.js': 'export default true;',
    'js/vendor/gsap.min.js': 'globalThis.gsap = {};',
    'images/family/Happy New Year’s.PNG': 'photo-fixture',
    'music/Happy New Year’s.MP3': 'audio-fixture',
    'music/README.md': '# Music instructions',
  };
  for (const [relative, contents] of Object.entries(files)) await writeFile(path.join(root, relative), contents);
  async function build(sha = '') {
    await execute(process.execPath, [path.join(root, 'scripts/build-gallery.mjs'), '--build'], { env: { ...process.env, GITHUB_SHA: sha } });
    return JSON.parse(await readFile(path.join(root, 'dist/images/manifest.json'), 'utf8'));
  }
  const read = (relative) => readFile(path.join(root, relative), 'utf8');
  return { root, files, build, read };
}

test('versions the complete dependency graph while preserving source files and repository paths', async (context) => {
  const { root, files, build, read } = await fixture(context);
  const manifest = await build();
  const version = manifest.version;
  assert.match(version, /^[a-f\d]{20}$/);
  const html = await read('dist/index.html');
  assert.ok(html.includes(`./favicon.svg?v=${version}`));
  assert.ok(html.includes(`./css/style.css?theme=dark&amp;v=${version}#sheet`));
  assert.ok(html.includes(`./js/vendor/gsap.min.js?v=${version}`));
  assert.ok(html.includes(`./js/app.js?v=${version}`));
  assert.ok(html.includes('href="#memory"'));
  assert.ok(html.includes('src="https://cdn.example/external.js"'));
  const app = await read('dist/js/app.js');
  for (const dependency of ['./ascii-renderer.js', './soundtrack.js', '../images/manifest.json', './dynamic.js']) assert.ok(app.includes(`${dependency}?v=${version}`));
  assert.ok(app.includes('https://example.com/remote.js'));
  assert.equal(app.includes('v=old'), false);
  const css = await read('dist/css/style.css');
  assert.ok(css.includes(`./fonts.css?v=${version}`));
  assert.ok(css.includes(`./extra.css?v=${version}`));
  assert.ok(css.includes(`../images/family/Happy%20New%20Year%E2%80%99s.PNG?v=${version}`));
  assert.ok(css.includes('url(https://example.com/photo.png)'));
  assert.ok(css.includes('url("data:image/svg+xml;base64,AA==")'));
  assert.ok((await read('dist/css/fonts.css')).includes(`./fonts/font.woff2?weight=400&v=${version}#font`));
  assert.equal(manifest.images[0].src, `images/family/Happy%20New%20Year%E2%80%99s.PNG?v=${version}`);
  assert.equal(manifest.music.src, `music/Happy%20New%20Year%E2%80%99s.MP3?v=${version}`);
  const mediaURL = new URL(manifest.images[0].src, 'https://example.com/wish/');
  assert.equal(decodeURIComponent(mediaURL.pathname), '/wish/images/family/Happy New Year’s.PNG');
  assert.equal(mediaURL.searchParams.get('v'), version);
  for (const [relative, contents] of Object.entries(files)) assert.equal(await read(relative), contents, `${relative} source must stay unchanged`);
  const sourceManifest = JSON.parse(await read('images/manifest.json'));
  assert.equal(sourceManifest.version, undefined);
  assert.equal(sourceManifest.images[0].src.includes('?'), false);
  await assert.rejects(readFile(path.join(root, 'dist/music/README.md')));
});

test('local release fingerprints are deterministic and change with scripts or media', async (context) => {
  const { root, build } = await fixture(context);
  const first = await build();
  assert.equal((await build()).version, first.version);
  await writeFile(path.join(root, 'js/soundtrack.js'), 'export const music = false;');
  const changedScript = await build();
  assert.notEqual(changedScript.version, first.version);
  await writeFile(path.join(root, 'images/family/Happy New Year’s.PNG'), 'a-new-photo-with-the-same-filename');
  const changedImage = await build();
  assert.notEqual(changedImage.version, changedScript.version);
  assert.notEqual(changedImage.images[0].src, changedScript.images[0].src);
});

test('valid GitHub SHAs identify workflow releases and invalid values safely fall back to hashing', async (context) => {
  const { build } = await fixture(context);
  const sha = 'ABCDEF01'.repeat(5);
  const manifest = await build(sha);
  assert.equal(manifest.version, sha.toLowerCase());
  assert.equal(new URL(manifest.music.src, 'https://example.com/wish/').searchParams.get('v'), sha.toLowerCase());
  const fallback = await build('invalid/?<release>');
  assert.match(fallback.version, /^[a-f\d]{20}$/);
  assert.equal(fallback.version, (await build()).version);
});
