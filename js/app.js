import { AsciiRenderer } from './ascii-renderer.js';

// Personalize the letter in index.html. Photos are discovered by npm run photos.
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const state = { images: [], current: -1, mode: 'ascii', playing: true, progress: 0, loadToken: 0, loaded: false };
const localURLs = new Set();
let toastTimer;
let lastAdvance = performance.now();
let renderer;
let celebrationFrame;

function announce(message) { $('#announcements').textContent = message; }
function toast(message) {
  clearTimeout(toastTimer);
  const element = $('#toast');
  element.textContent = message;
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 6500);
}

function renderProgress(progress, info = {}) {
  state.progress = progress;
  const percent = Math.round(progress * 100);
  $('#render-percent').textContent = `${String(percent).padStart(3, '0')}%`;
  $('#render-progress-fill').style.transform = `scaleX(${progress})`;
  $('#render-status').textContent = !state.playing ? 'PAUSED' : progress < 1 ? 'DRAWING YOUR MEMORY' : state.mode === 'photo' ? 'THE ORIGINAL MOMENT' : 'A MEMORY, REIMAGINED';
  if (info.total) $('#character-count').textContent = `${info.characters.toLocaleString()} / ${info.total.toLocaleString()} CHARACTERS`;
}

try {
  renderer = new AsciiRenderer($('#portrait-canvas'), {
    mode: 'ascii', background: '#11150f', maxColumns: 120, revealDuration: 5400, onProgress: renderProgress,
  });
} catch (error) {
  console.error('The ASCII canvas could not start:', error);
  toast('This browser cannot draw the ASCII canvas. Your photos are still available below.');
  $('#render-status').textContent = 'CANVAS UNAVAILABLE';
}

function createMemoryCard(memory, index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'memory-card';
  button.setAttribute('aria-label', `Render memory ${index + 1}: ${memory.name}`);
  button.setAttribute('aria-pressed', 'false');
  const image = document.createElement('img');
  image.src = memory.src;
  image.alt = memory.alt || memory.name;
  image.loading = 'lazy';
  const label = document.createElement('span');
  label.className = 'memory-card-label';
  const number = document.createElement('span');
  number.textContent = `MEMORY_${String(index + 1).padStart(3, '0')}`;
  const selected = document.createElement('span');
  selected.className = 'selected-mark';
  selected.textContent = '↗';
  selected.setAttribute('aria-hidden', 'true');
  label.append(number, selected);
  button.append(image, label);
  button.addEventListener('click', () => {
    if (index === state.current && state.loaded) replay();
    else void selectMemory(index);
    if (window.innerWidth < 721) $('#terminal-window').scrollIntoView({ behavior: motionPreference.matches ? 'instant' : 'smooth', block: 'center' });
  });
  return button;
}

function updateGallery() {
  $('#memory-gallery').replaceChildren(...state.images.map(createMemoryCard));
  $('#memory-count').textContent = `${String(state.images.length).padStart(3, '0')} ${state.images.length === 1 ? 'MEMORY' : 'MEMORIES'} LOADED`;
  const empty = state.images.length === 0;
  $('#canvas-empty').hidden = !empty;
  $('#portrait-canvas').hidden = empty;
  $('#image-counter').textContent = empty ? '00 / 00' : `${String(state.current + 1).padStart(2, '0')} / ${String(state.images.length).padStart(2, '0')}`;
  if (empty) $('#render-status').textContent = 'WAITING FOR A MEMORY';
  updateControls();
}

function updateControls() {
  const unavailable = !renderer || !state.loaded;
  $('#replay-button').disabled = unavailable;
  $('#pause-button').disabled = unavailable;
  $$('[data-mode]').forEach((button) => { button.disabled = unavailable; });
}

async function selectMemory(index) {
  if (!state.images[index] || !renderer) return;
  const token = ++state.loadToken;
  state.current = index;
  state.loaded = false;
  updateControls();
  lastAdvance = performance.now();
  const memory = state.images[index];
  $('#render-status').textContent = 'LOADING MEMORY';
  $('#terminal-filename').textContent = `memory_${String(index + 1).padStart(3, '0')}.ascii`;
  $('#portrait-canvas').setAttribute('aria-label', `${memory.alt || memory.name}, rendered as ${state.mode === 'ascii' ? 'ASCII characters' : state.mode === 'blend' ? 'a blend of a photo and ASCII characters' : 'a photograph'}`);
  $('#image-counter').textContent = `${String(index + 1).padStart(2, '0')} / ${String(state.images.length).padStart(2, '0')}`;
  $$('.memory-card').forEach((card, cardIndex) => card.setAttribute('aria-pressed', String(cardIndex === index)));
  try {
    await renderer.setImage(memory.src);
    if (token !== state.loadToken) return;
    state.loaded = true;
    $('#canvas-empty').hidden = true;
    $('#portrait-canvas').hidden = false;
    updateControls();
    announce(`Memory ${index + 1} of ${state.images.length} loaded.`);
  } catch (error) {
    if (token !== state.loadToken) return;
    console.warn('A memory could not be loaded:', error);
    $('#render-status').textContent = 'COULD NOT LOAD THIS MEMORY';
    toast('This photo could not be opened. Try another memory, or add a JPG, PNG, or WebP image.');
    updateControls();
  }
}

function setPlaying(playing) {
  state.playing = playing;
  renderer?.setPlaying(playing);
  lastAdvance = performance.now();
  const button = $('#pause-button');
  button.setAttribute('aria-pressed', String(!playing));
  button.setAttribute('aria-label', playing ? 'Pause animation' : 'Resume animation');
  button.title = playing ? 'Pause animation' : 'Resume animation';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  icon.setAttribute('d', playing ? 'M2 1v12M10 1v12' : 'M2 1L11 7L2 13Z');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', playing ? '3' : '0');
  icon.setAttribute('fill', playing ? 'none' : 'currentColor');
  $('#pause-icon').replaceChildren(icon);
  $('.orbit-star svg').style.animationPlayState = playing ? 'running' : 'paused';
  $('.typing-cursor').style.animationPlayState = playing ? 'running' : 'paused';
  if (state.loaded) renderProgress(state.progress);
}

function replay() {
  if (!renderer || !state.loaded) return;
  setPlaying(true);
  renderer.replay();
  announce('Replaying your memory, one character at a time.');
}

$('#replay-button').addEventListener('click', replay);
$('#pause-button').addEventListener('click', () => setPlaying(!state.playing));
$$('[data-mode]').forEach((button) => button.addEventListener('click', () => {
  state.mode = button.dataset.mode;
  renderer?.setMode(state.mode);
  $$('[data-mode]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
  const memory = state.images[state.current];
  if (memory) $('#portrait-canvas').setAttribute('aria-label', `${memory.alt || memory.name}, ${state.mode} view`);
  renderProgress(state.progress);
  announce(`Showing ${state.mode} view.`);
}));

$$('[data-add-photos]').forEach((button) => button.addEventListener('click', () => $('#photo-input').click()));
$('#photo-input').addEventListener('change', (event) => {
  const files = [...event.target.files].filter((file) => /.(jpe?g|png|webp|gif|avif)$/i.test(file.name));
  const first = state.images.length;
  for (const file of files) {
    const src = URL.createObjectURL(file);
    localURLs.add(src);
    const name = file.name.replace(/.[^.]+$/, '').replace(/[_-]+/g, ' ');
    state.images.push({ src, name, alt: name });
  }
  if (files.length) {
    updateGallery();
    void selectMemory(first);
    toast(`${files.length} ${files.length === 1 ? 'memory' : 'memories'} added for this visit. To publish them, put the files in the images folder and push to GitHub.`);
  } else toast('Choose JPG, PNG, WebP, GIF, or AVIF images.');
  event.target.value = '';
});

async function loadGallery() {
  try {
    const response = await fetch(new URL('../images/manifest.json', import.meta.url));
    if (!response.ok) throw new Error(`Gallery request returned ${response.status}`);
    const manifest = await response.json();
    if (!Array.isArray(manifest.images)) throw new Error('Invalid gallery manifest');
    state.images = manifest.images.filter((item) => item && typeof item.src === 'string' && typeof item.name === 'string');
    updateGallery();
    if (state.images.length) await selectMemory(0);
  } catch (error) {
    console.warn('Gallery could not be loaded:', error);
    updateGallery();
    toast('The gallery could not load. Run npm run photos to refresh it, or choose photos to preview.');
  }
}

// Hold the target across midnight so the countdown ends instead of jumping a year.
const initialDate = new Date();
const isNewYearDay = initialDate.getMonth() === 0 && initialDate.getDate() === 1;
const targetYear = initialDate.getFullYear() + (isNewYearDay ? 0 : 1);
const targetDate = new Date(targetYear, 0, 1);
$$('[data-year]').forEach((element) => { element.textContent = targetYear; });
$('#target-date').textContent = `JAN 01, ${targetYear}`;
let countdownCompleted = isNewYearDay;
function tickCountdown() {
  const remaining = Math.max(0, targetDate.getTime() - Date.now());
  const units = { days: Math.floor(remaining / 86400000), hours: Math.floor(remaining / 3600000) % 24, minutes: Math.floor(remaining / 60000) % 60, seconds: Math.floor(remaining / 1000) % 60 };
  for (const [key, value] of Object.entries(units)) {
    const element = $(`#${key}`);
    const text = String(value).padStart(2, '0');
    if (element.textContent !== text) {
      element.textContent = text;
      if (window.gsap && !motionPreference.matches) window.gsap.fromTo(element, { y: 3, opacity: .5 }, { y: 0, opacity: 1, duration: .3, overwrite: true });
    }
  }
  $('.countdown').setAttribute('aria-label', remaining ? `${units.days} days, ${units.hours} hours, ${units.minutes} minutes, ${units.seconds} seconds until ${targetYear}` : `Happy New Year ${targetYear}`);
  if (remaining === 0) {
    $('#countdown-caption').textContent = `HERE’S TO A BEAUTIFUL ${targetYear}`;
    if (!countdownCompleted) {
      countdownCompleted = true;
      if (!document.hidden && !document.querySelector('dialog[open]')) openWish();
    }
  }
}
tickCountdown();
setInterval(tickCountdown, 1000);

function openLetter() {
  $('#wish-dialog').close();
  if ($('#letter-dialog').open) return;
  $('#letter-dialog').showModal();
  if (window.gsap && !motionPreference.matches) window.gsap.fromTo($('#letter-dialog'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .4, ease: 'power3.out' });
}
function openWish() {
  $('#letter-dialog').close();
  if ($('#wish-dialog').open) return;
  $('#wish-dialog').showModal();
  renderer?.burst();
  if (window.gsap && !motionPreference.matches) {
    window.gsap.fromTo($$('.wish-content > *'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .8, stagger: .09, ease: 'power3.out' });
    window.gsap.fromTo($('.wish-star'), { rotation: -100, scale: .5 }, { rotation: 0, scale: 1, duration: 1.4, ease: 'power3.out' });
  }
  startCelebration();
  announce(`Happy New Year ${targetYear}. May this year be kind to you.`);
}
$$('[data-open-letter]').forEach((button) => button.addEventListener('click', openLetter));
$('#celebrate-button').addEventListener('click', openWish);
$('#letter-wish').addEventListener('click', openWish);
$('#wish-note').addEventListener('click', openLetter);
$$('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
$$('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
}));
$('#wish-dialog').addEventListener('close', () => cancelAnimationFrame(celebrationFrame));

function startCelebration() {
  cancelAnimationFrame(celebrationFrame);
  const canvas = $('#celebration-canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  const colors = ['#ccff7a', '#e8f4cb', '#809f58', '#e7c48a'];
  if (motionPreference.matches) {
    for (let i = 0; i < 25; i++) {
      ctx.fillStyle = colors[i % 4];
      ctx.globalAlpha = .3;
      ctx.fillRect(((i * 137) % width), ((i * 97) % height), 2, 2);
    }
    return;
  }
  const start = performance.now();
  const bursts = Array.from({ length: 8 }, (_, i) => ({
    at: i * 650, x: (.12 + Math.random() * .76) * width, y: (.1 + Math.random() * .55) * height,
    particles: Array.from({ length: 55 }, (_, p) => ({ angle: p / 55 * Math.PI * 2, speed: 24 + Math.random() * 80, size: 1 + Math.random() * 2, color: colors[p % colors.length], char: ['+', '*', '.', '·'][p % 4] })),
  }));
  const frame = (now) => {
    if (!$('#wish-dialog').open || document.hidden || motionPreference.matches) return;
    const time = now - start;
    ctx.clearRect(0, 0, width, height);
    for (const burst of bursts) {
      const age = (time - burst.at) / 1000;
      if (age < 0 || age > 2.7) continue;
      for (const particle of burst.particles) {
        const distance = particle.speed * (1 - Math.exp(-age * 1.6));
        const x = burst.x + Math.cos(particle.angle) * distance;
        const y = burst.y + Math.sin(particle.angle) * distance + age * age * 12;
        ctx.globalAlpha = Math.max(0, 1 - age / 2.7) * .7;
        ctx.fillStyle = particle.color;
        ctx.font = `${particle.size * 5}px monospace`;
        ctx.fillText(particle.char, x, y);
      }
    }
    if (time < 7700) celebrationFrame = requestAnimationFrame(frame);
  };
  celebrationFrame = requestAnimationFrame(frame);
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|BUTTON|A|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
  if (event.code === 'Space') { event.preventDefault(); setPlaying(!state.playing); }
  if (event.key.toLowerCase() === 'r') replay();
  if (event.key === 'ArrowRight' && state.images.length > 1) { event.preventDefault(); void selectMemory((state.current + 1) % state.images.length); }
  if (event.key === 'ArrowLeft' && state.images.length > 1) { event.preventDefault(); void selectMemory((state.current - 1 + state.images.length) % state.images.length); }
});

setInterval(() => {
  if (state.playing && state.loaded && state.progress === 1 && state.images.length > 1 && !document.hidden && !motionPreference.matches && !document.querySelector('dialog[open]') && performance.now() - lastAdvance > 14000) void selectMemory((state.current + 1) % state.images.length);
}, 1000);

document.addEventListener('visibilitychange', () => { lastAdvance = performance.now(); });
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  renderer?.destroy();
  for (const url of localURLs) URL.revokeObjectURL(url);
  cancelAnimationFrame(celebrationFrame);
});

if (window.gsap && !motionPreference.matches) {
  window.gsap.timeline({ defaults: { ease: 'power3.out' } })
    .from('.site-header', { y: -12, opacity: 0, duration: .7 })
    .from('.eyebrow', { y: 12, opacity: 0, duration: .6 }, '-=.45')
    .from('.title-line', { y: 38, opacity: 0, stagger: .12, duration: 1 }, '-=.35')
    .from('.hero-subtitle, .hero-description, .hero-actions, .countdown-block', { y: 18, opacity: 0, stagger: .09, duration: .7 }, '-=.7')
    .from('.visual-column', { y: 24, opacity: 0, duration: 1 }, '-=.95')
    .from('.chapter-divider, .memories-section, .letter-teaser', { y: 16, opacity: 0, stagger: .12, duration: .7 }, '-=.4');
}
void loadGallery();
