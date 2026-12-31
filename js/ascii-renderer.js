const GLYPHS = ' .,:;i1tfLCG08@';
const SCRAMBLE = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ@#$%&*+=:;';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const easeOut = value => 1 - (1 - value) ** 3;

/** A small, dependency-free image synthesizer. All measurements are CSS pixels. */
export class AsciiRenderer {
  constructor(canvas, options = {}) {
    if (!canvas?.getContext) throw new TypeError('AsciiRenderer needs a canvas element.');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('Your browser could not create a canvas renderer.');
    this.options = options;
    this.mode = ['ascii', 'photo', 'blend'].includes(options.mode) ? options.mode : 'ascii';
    this.playing = true;
    this.destroyed = false;
    this.image = null;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.requestId = 0;
    this.frameId = 0;
    this.time = 0;
    this.lastFrame = 0;
    this.revealStart = -Infinity;
    this.burstStart = -Infinity;
    this.oldFrame = null;
    this.cells = [];
    this.duration = clamp(Number(options.revealDuration) || 4200, 1000, 12000);
    this.lastProgress = -1;
    this.assembled = document.createElement('canvas');
    this.assembledCtx = this.assembled.getContext('2d');
    this.ascii = document.createElement('canvas');
    this.asciiCtx = this.ascii.getContext('2d');
    this.sampler = document.createElement('canvas');
    this.samplerCtx = this.sampler.getContext('2d', { willReadFrequently: true });
    if (!this.asciiCtx || !this.samplerCtx || !this.assembledCtx) throw new Error('Canvas rendering is unavailable.');
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;
    this.onMotionChange = event => {
      this.reducedMotion = event.matches;
      this.revealStart = -Infinity;
      this.oldFrame = null;
      this.syncAnimation();
    };
    this.onVisibilityChange = () => this.syncAnimation();
    this.onResize = () => this.resize();
    this.tick = timestamp => {
      this.frameId = 0;
      if (this.destroyed || !this.shouldAnimate()) return;
      // 30 fps is enough for a soft scanline and avoids wasting a phone's battery.
      if (!this.lastFrame || timestamp - this.lastFrame >= 1000 / 30 - 1) {
        this.time += this.lastFrame ? Math.min(timestamp - this.lastFrame, 60) : 0;
        this.lastFrame = timestamp;
        this.draw();
      }
      this.frameId = requestAnimationFrame(this.tick);
    };
    this.motionQuery.addEventListener?.('change', this.onMotionChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.onResize);
      this.observer.observe(canvas);
    } else {
      window.addEventListener('resize', this.onResize);
    }
    this.resize();
    this.syncAnimation();
  }

  async setImage(src) {
    if (this.destroyed) return;
    const requestId = ++this.requestId;
    const next = new Image();
    next.decoding = 'async';
    // Cross-origin images need CORS permission before their pixels can be sampled.
    const url = new URL(src, document.baseURI);
    if (url.origin !== location.origin && url.protocol !== 'blob:' && url.protocol !== 'data:') {
      next.crossOrigin = 'anonymous';
    }
    await new Promise((resolve, reject) => {
      next.onload = resolve;
      next.onerror = () => reject(new Error(`Could not load image: ${src}`));
      next.src = src;
    });
    if (requestId !== this.requestId || this.destroyed) return;
    if (!next.naturalWidth || !next.naturalHeight) throw new Error('The image has no dimensions.');
    if (this.image && !this.reducedMotion && this.playing) {
      this.oldFrame = document.createElement('canvas');
      this.oldFrame.width = this.canvas.width;
      this.oldFrame.height = this.canvas.height;
      this.oldFrame.getContext('2d').drawImage(this.canvas, 0, 0);
    }
    const previous = this.image;
    this.image = next;
    try {
      this.buildImage();
    } catch (error) {
      this.image = previous;
      this.oldFrame = null;
      if (previous) this.buildImage();
      throw new Error('This image cannot be converted to ASCII. Use an image from this site or one that allows CORS.', { cause: error });
    }
    this.revealStart = this.reducedMotion || !this.playing ? -Infinity : this.time;
    this.lastProgress = -1;
    this.draw();
    this.syncAnimation();
  }

  setMode(mode) {
    if (!['ascii', 'photo', 'blend'].includes(mode)) throw new RangeError('Mode must be ascii, photo, or blend.');
    if (this.mode === mode || this.destroyed) return;
    this.mode = mode;
    this.draw();
  }

  setPlaying(playing) {
    this.playing = Boolean(playing);
    this.syncAnimation();
  }

  /** Reprint the current image, including every character's decode animation. */
  replay() {
    if (this.destroyed || !this.image) return;
    this.oldFrame = null;
    this.resetConstruction();
    this.revealStart = this.reducedMotion ? -Infinity : this.time;
    this.lastProgress = -1;
    this.syncAnimation();
  }

  burst() {
    if (this.destroyed || this.reducedMotion || !this.playing) return;
    this.burstStart = this.time;
    this.syncAnimation();
  }

  shouldAnimate() {
    return this.playing && !this.reducedMotion && !document.hidden;
  }

  syncAnimation() {
    if (this.destroyed) return;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.lastFrame = 0;
    this.draw();
    if (this.shouldAnimate()) this.frameId = requestAnimationFrame(this.tick);
  }

  resize() {
    if (this.destroyed) return;
    const bounds = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2400000 / (width * height)));
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.oldFrame = null;
    if (this.image) this.buildImage();
    this.draw();
  }

  buildImage() {
    if (!this.image) return;
    const { width, height, image, dpr } = this;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    this.imageWidth = image.naturalWidth * scale;
    this.imageHeight = image.naturalHeight * scale;
    this.offsetX = (width - this.imageWidth) / 2;
    this.offsetY = (height - this.imageHeight) / 2;
    // Sample against the contained image, not the wider terminal. A portrait
    // still needs enough columns to describe a face when its display is narrow.
    const columns = clamp(Math.round(this.imageWidth / 2.6), 72, this.options.maxColumns || 112);
    const cellWidth = this.imageWidth / columns;
    const rows = Math.max(1, Math.round(this.imageHeight / (cellWidth * 1.6)));
    this.cellWidth = cellWidth;
    this.cellHeight = this.imageHeight / rows;
    this.columns = columns;
    this.rows = rows;
    this.sampler.width = columns;
    this.sampler.height = rows;
    this.samplerCtx.drawImage(image, 0, 0, columns, rows);
    const pixels = this.samplerCtx.getImageData(0, 0, columns, rows).data;
    this.ascii.width = this.canvas.width;
    this.ascii.height = this.canvas.height;
    const ctx = this.asciiCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const fontSize = this.cellHeight * 1.04;
    this.font = `500 ${fontSize}px "Courier New", monospace`;
    ctx.font = this.font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    this.cells = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const pixel = (row * columns + column) * 4;
        const luminance = (pixels[pixel] * 0.2126 + pixels[pixel + 1] * 0.7152 + pixels[pixel + 2] * 0.0722) / 255;
        const light = clamp((luminance - 0.045) / 0.82, 0, 1) ** 0.86;
        const glyph = GLYPHS[Math.floor(light * (GLYPHS.length - 1))];
        if (glyph === ' ' || pixels[pixel + 3] < 10) continue;
        const x = this.offsetX + (column + 0.5) * cellWidth;
        const y = this.offsetY + (row + 0.5) * this.cellHeight;
        // Bright values become soft ivory; the shadows stay electric green.
        const red = Math.round(84 + light * 166);
        const green = Math.round(120 + light * 130);
        const blue = Math.round(36 + light * 182);
        const color = `rgb(${red}, ${green}, ${blue})`;
        const alpha = 0.68 + light * 0.32;
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        ctx.fillText(glyph, x, y, cellWidth * 1.2);
        const seed = ((row * 374761393 + column * 668265263) >>> 0) % 997;
        // A tilted, uneven wave follows reading order. Every cell gets its own
        // start and settling time, so the image really prints character by character.
        const order = (row / rows) * 0.77 + (column / columns) * 0.14
          + Math.sin(column * 0.22) * 0.023 + (seed / 997) * 0.045;
        const settle = 170 + (seed % 180);
        this.cells.push({ x, y, glyph, light, column, row, color, alpha, seed, order, settle });
      }
    }
    ctx.globalAlpha = 1;
    this.printQueue = [...this.cells].sort((a, b) => a.order - b.order);
    const first = this.printQueue[0]?.order || 0;
    const span = (this.printQueue.at(-1)?.order || 1) - first || 1;
    for (const cell of this.printQueue) {
      cell.start = ((cell.order - first) / span) * (this.duration - 350);
    }
    this.resetConstruction();
  }

  resetConstruction() {
    this.assembled.width = this.canvas.width;
    this.assembled.height = this.canvas.height;
    this.assembledCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.assembledCtx.font = this.font;
    this.assembledCtx.textBaseline = 'middle';
    this.assembledCtx.textAlign = 'center';
    this.nextCell = 0;
    this.totalSettled = 0;
    this.activeCells = [];
  }

  advanceConstruction(elapsed) {
    while (this.nextCell < this.printQueue.length && this.printQueue[this.nextCell].start <= elapsed) {
      this.activeCells.push(this.printQueue[this.nextCell++]);
    }
    const active = [];
    const ink = this.assembledCtx;
    for (const cell of this.activeCells) {
      if (elapsed - cell.start >= cell.settle) {
        ink.fillStyle = cell.color;
        ink.globalAlpha = cell.alpha;
        ink.fillText(cell.glyph, cell.x, cell.y, this.cellWidth * 1.2);
        this.totalSettled++;
      } else {
        active.push(cell);
      }
    }
    this.activeCells = active;
    ink.globalAlpha = 1;
  }

  drawConstructing(elapsed) {
    const { ctx, width, height } = this;
    this.advanceConstruction(elapsed);
    ctx.drawImage(this.assembled, 0, 0, width, height);
    ctx.save();
    ctx.font = this.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const cell of this.activeCells) {
      const age = elapsed - cell.start;
      const settling = clamp(age / cell.settle, 0, 1);
      const decoding = settling < 0.72;
      const glyph = decoding ? SCRAMBLE[(cell.seed + Math.floor(age / 42)) % SCRAMBLE.length] : cell.glyph;
      ctx.fillStyle = decoding ? (cell.seed % 4 === 0 ? '#f3ffe3' : '#c8ff7a') : cell.color;
      ctx.globalAlpha = decoding ? 0.86 : cell.alpha;
      // The live edge has a tiny vertical arrival, then snaps into its exact cell.
      ctx.fillText(glyph, cell.x, cell.y - (1 - settling) * 3.5, this.cellWidth * 1.2);
    }
    ctx.restore();
  }

  reportProgress(progress) {
    // Flooring reserves 100 for the actual completed frame. Rounding used to
    // emit 100 at 99.5%, which could swallow the final exact `1` callback.
    const rounded = Math.floor(progress * 100);
    if (rounded === this.lastProgress) return;
    this.lastProgress = rounded;
    this.options.onProgress?.(progress, {
      characters: progress === 1 ? this.cells.length : this.totalSettled,
      total: this.cells.length,
    });
  }

  draw() {
    if (this.destroyed) return;
    const { ctx, width, height, image } = this;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.options.background || '#080b08';
    ctx.fillRect(0, 0, width, height);
    this.drawAmbient();
    if (!image) {
      ctx.restore();
      return;
    }
    const elapsed = this.time - this.revealStart;
    const progress = clamp(elapsed / this.duration, 0, 1);
    if (this.oldFrame && elapsed < 500) {
      ctx.globalAlpha = 1 - easeOut(elapsed / 500);
      ctx.drawImage(this.oldFrame, 0, 0, width, height);
      ctx.globalAlpha = 1;
    } else {
      this.oldFrame = null;
    }
    ctx.save();
    if (this.mode !== 'ascii') {
      ctx.save();
      ctx.globalAlpha = this.mode === 'photo' ? easeOut(progress) : progress ** 1.8 * 0.78;
      ctx.filter = this.mode === 'photo' ? 'none' : 'grayscale(0.8) brightness(0.74) contrast(1.14)';
      ctx.drawImage(image, this.offsetX, this.offsetY, this.imageWidth, this.imageHeight);
      ctx.restore();
    }
    if (this.mode !== 'photo') {
      ctx.save();
      ctx.globalAlpha *= this.mode === 'ascii' ? 1 : 0.87;
      if (this.mode === 'blend') ctx.globalCompositeOperation = 'screen';
      if (progress === 1) {
        ctx.drawImage(this.ascii, 0, 0, width, height);
      } else {
        this.drawConstructing(elapsed);
      }
      ctx.restore();
    }
    // A quiet vertical vignette helps the portrait sit inside the terminal.
    const vignette = ctx.createLinearGradient(0, this.offsetY, 0, this.offsetY + this.imageHeight);
    vignette.addColorStop(0, 'rgba(8, 11, 8, 0.24)');
    vignette.addColorStop(0.1, 'rgba(8, 11, 8, 0)');
    vignette.addColorStop(0.8, 'rgba(8, 11, 8, 0)');
    vignette.addColorStop(1, 'rgba(8, 11, 8, 0.22)');
    ctx.fillStyle = vignette;
    ctx.fillRect(this.offsetX, this.offsetY, this.imageWidth, this.imageHeight);
    ctx.restore();
    if (!this.reducedMotion && this.playing) {
      // The decode front is made of actual individual glyphs; the idle scan is
      // only an ambient detail after printing finishes.
      if (progress === 1) this.drawScan(null);
      this.drawBurst();
    }
    ctx.restore();
    this.reportProgress(progress);
  }

  drawAmbient() {
    const { ctx, width, height } = this;
    ctx.save();
    ctx.strokeStyle = 'rgba(178, 219, 109, 0.045)';
    ctx.lineWidth = 0.5;
    const step = 32;
    ctx.beginPath();
    for (let x = (width % step) / 2; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = (height % step) / 2; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(197, 242, 144, 0.13)';
    ctx.font = '8px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const drift = this.reducedMotion ? 0 : (this.time * 0.003) % 32;
    for (let row = 0; row < Math.ceil(height / 32); row++) {
      const label = ((row * 79 + Math.floor(this.time / 3000)) % 65536).toString(16).padStart(4, '0');
      ctx.fillText(label, 9, row * 32 + drift);
      ctx.fillText(label.split('').reverse().join(''), width - 29, row * 32 + drift);
    }
    ctx.restore();
  }

  drawScan(revealY) {
    const { ctx, width, height } = this;
    const scanY = revealY ?? ((this.time * 0.035) % (height + 100)) - 50;
    const gradient = ctx.createLinearGradient(0, scanY - 38, 0, scanY + 3);
    gradient.addColorStop(0, 'rgba(199, 255, 130, 0)');
    gradient.addColorStop(0.95, `rgba(199, 255, 130, ${revealY === null ? 0.07 : 0.15})`);
    gradient.addColorStop(1, 'rgba(199, 255, 130, 0)');
    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(0, scanY - 38, width, 41);
    ctx.fillStyle = `rgba(205, 255, 145, ${revealY === null ? 0.18 : 0.7})`;
    ctx.fillRect(this.offsetX, scanY, this.imageWidth, 0.7);
    ctx.restore();
  }

  drawBurst() {
    const elapsed = this.time - this.burstStart;
    if (elapsed < 0 || elapsed > 1300 || !this.cells.length) return;
    const { ctx, width, height } = this;
    const progress = elapsed / 1300;
    const strength = Math.sin(progress * Math.PI) * (1 - progress);
    ctx.save();
    ctx.fillStyle = '#d9ffa3';
    ctx.font = `${this.cellHeight}px "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.9 * (1 - progress);
    const interval = Math.max(1, Math.floor(this.cells.length / 180));
    for (let index = 0; index < this.cells.length; index += interval) {
      const cell = this.cells[index];
      const angle = index * 2.39996;
      const distance = strength * (45 + (index % 80));
      const x = cell.x + Math.cos(angle) * distance;
      const y = cell.y + Math.sin(angle) * distance;
      if (x > 0 && x < width && y > 0 && y < height) ctx.fillText(cell.glyph, x, y);
    }
    ctx.restore();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.requestId++;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.observer?.disconnect();
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.motionQuery.removeEventListener?.('change', this.onMotionChange);
    this.cells = [];
    this.printQueue = [];
    this.activeCells = [];
    this.oldFrame = null;
    this.image = null;
  }
}
