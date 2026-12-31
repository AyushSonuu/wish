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
    this.highDetail = options.detail !== 'standard';
    this.autoBlend = Boolean(options.autoBlend);
    this.patternSeed = Math.random() * Math.PI * 2;
    this.fit = options.fit === 'cover' ? 'cover' : 'contain';
    this.focus = {
      x: clamp(Number.isFinite(options.focus?.x) ? options.focus.x : 0.55, 0, 1),
      y: clamp(Number.isFinite(options.focus?.y) ? options.focus.y : 0.23, 0, 1),
    };
    this.focusScreen = options.focusScreen ? {
      x: clamp(Number.isFinite(options.focusScreen.x) ? options.focusScreen.x : 0.6, 0, 1),
      y: clamp(Number.isFinite(options.focusScreen.y) ? options.focusScreen.y : 0.34, 0, 1),
    } : null;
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
    this.blendStart = 0;
    this.burstStart = -Infinity;
    this.oldFrame = null;
    this.cells = [];
    this.duration = clamp(Number(options.revealDuration) || 4200, 1000, 12000);
    this.lastProgress = -1;
    this.assembled = document.createElement('canvas');
    this.assembledCtx = this.assembled.getContext('2d');
    this.ascii = document.createElement('canvas');
    this.asciiCtx = this.ascii.getContext('2d');
    this.photoLayer = document.createElement('canvas');
    this.photoCtx = this.photoLayer.getContext('2d');
    this.sampler = document.createElement('canvas');
    this.samplerCtx = this.sampler.getContext('2d', { willReadFrequently: true });
    if (!this.asciiCtx || !this.samplerCtx || !this.assembledCtx || !this.photoCtx) throw new Error('Canvas rendering is unavailable.');
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;
    this.onMotionChange = event => {
      this.reducedMotion = event.matches;
      this.revealStart = -Infinity;
      this.blendStart = this.time;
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
        this.time += this.lastFrame ? Math.min(timestamp - this.lastFrame, 120) : 0;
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
    this.patternSeed = Math.random() * Math.PI * 2;
    try {
      this.buildImage();
    } catch (error) {
      this.image = previous;
      this.oldFrame = null;
      if (previous) this.buildImage();
      throw new Error('This image cannot be converted to ASCII. Use an image from this site or one that allows CORS.', { cause: error });
    }
    this.revealStart = this.reducedMotion || !this.playing ? -Infinity : this.time;
    this.blendStart = this.time + (this.reducedMotion || !this.playing ? 0 : this.duration);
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

  /** Adjust portrait framing in normalized source-image coordinates, then reprint. */
  setFocus(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) {
      throw new TypeError('Focus needs finite x and y coordinates.');
    }
    this.focus = { x: clamp(point.x, 0, 1), y: clamp(point.y, 0, 1) };
    if (this.destroyed || !this.image) return;
    this.buildImage();
    this.replay();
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
    this.blendStart = this.time + (this.reducedMotion ? 0 : this.duration);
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
    const scale = this.fit === 'cover'
      ? Math.max(width / image.naturalWidth, height / image.naturalHeight)
      : Math.min(width / image.naturalWidth, height / image.naturalHeight);
    this.imageWidth = image.naturalWidth * scale;
    this.imageHeight = image.naturalHeight * scale;
    const portraitViewport = width < 700 || width / height < 0.85;
    const screenFocus = this.focusScreen || (portraitViewport ? { x: 0.5, y: 0.27 } : { x: 0.6, y: 0.34 });
    if (this.fit === 'cover') {
      // Keep the eye point at the requested viewport position wherever cover
      // permits it. Clamping prevents any empty strips around the photograph.
      this.offsetX = clamp(width * screenFocus.x - this.imageWidth * this.focus.x, width - this.imageWidth, 0);
      this.offsetY = clamp(height * screenFocus.y - this.imageHeight * this.focus.y, height - this.imageHeight, 0);
    } else {
      this.offsetX = (width - this.imageWidth) / 2;
      this.offsetY = (height - this.imageHeight) / 2;
    }
    this.eyeX = this.offsetX + this.imageWidth * this.focus.x;
    this.eyeY = this.offsetY + this.imageHeight * this.focus.y;
    const gridWidth = this.fit === 'cover' ? width : this.imageWidth;
    const gridHeight = this.fit === 'cover' ? height : this.imageHeight;
    const gridX = this.fit === 'cover' ? 0 : this.offsetX;
    const gridY = this.fit === 'cover' ? 0 : this.offsetY;
    // Sample against the contained image, not the wider terminal. A portrait
    // still needs enough columns to describe a face when its display is narrow.
    const columns = this.fit === 'cover'
      ? portraitViewport
        ? this.highDetail
          ? clamp(Math.round(width / 1.65), 220, Math.min(250, this.options.maxColumns || 360))
          : clamp(Math.round(width / 2.9), 120, Math.min(144, this.options.maxColumns || 220))
        : this.highDetail
          ? clamp(Math.round(width / 4.35), 280, this.options.maxColumns || 360)
          : clamp(Math.round(width / 6.8), 160, this.options.maxColumns || 220)
      : clamp(Math.round(this.imageWidth / 2.6), 72, this.options.maxColumns || 112);
    const cellWidth = gridWidth / columns;
    const maxCells = this.highDetail && this.fit === 'cover' ? 90000 : 35000;
    const rows = Math.max(1, Math.min(Math.floor(maxCells / columns), Math.round(gridHeight / (cellWidth * (this.fit === 'cover' ? 1.5 : 1.6)))));
    this.cellWidth = cellWidth;
    this.cellHeight = gridHeight / rows;
    this.columns = columns;
    this.rows = rows;
    this.sampler.width = columns;
    this.sampler.height = rows;
    if (this.fit === 'cover') {
      // Sample only the visible source crop; off-screen portrait pixels never
      // allocate glyphs or take part in the print animation.
      this.sourceCrop = { x: -this.offsetX / scale, y: -this.offsetY / scale, width: width / scale, height: height / scale };
      const crop = this.sourceCrop;
      this.samplerCtx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, columns, rows);
    } else {
      this.sourceCrop = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
      this.samplerCtx.drawImage(image, 0, 0, columns, rows);
    }
    this.photoLayer.width = this.canvas.width;
    this.photoLayer.height = this.canvas.height;
    this.photoCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.photoCtx.filter = 'grayscale(0.55) brightness(0.9) contrast(1.08)';
    const crop = this.sourceCrop;
    this.photoCtx.drawImage(image, crop.x, crop.y, crop.width, crop.height, gridX, gridY, gridWidth, gridHeight);
    this.photoCtx.filter = 'none';
    const pixels = this.samplerCtx.getImageData(0, 0, columns, rows).data;
    const luminances = new Float32Array(columns * rows);
    for (let index = 0; index < luminances.length; index++) {
      const pixel = index * 4;
      luminances[index] = (pixels[pixel] * 0.2126 + pixels[pixel + 1] * 0.7152 + pixels[pixel + 2] * 0.0722) / 255;
    }
    this.ascii.width = this.canvas.width;
    this.ascii.height = this.canvas.height;
    const ctx = this.asciiCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const fontSize = this.cellHeight * 1.04;
    this.font = `${this.fit === 'cover' ? 600 : 500} ${fontSize}px "Courier New", monospace`;
    ctx.font = this.font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    this.cells = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const pixel = (row * columns + column) * 4;
        const index = row * columns + column;
        let luminance = luminances[index];
        let edgeStrength = 0;
        if (this.fit === 'cover') {
          const left = luminances[row * columns + Math.max(0, column - 1)];
          const right = luminances[row * columns + Math.min(columns - 1, column + 1)];
          const up = luminances[Math.max(0, row - 1) * columns + column];
          const down = luminances[Math.min(rows - 1, row + 1) * columns + column];
          const neighbors = (left + right + up + down) * 0.25;
          edgeStrength = clamp(Math.hypot(left - right, up - down) * 2.4, 0, 1);
          // A mild local contrast lift preserves eyes, hair, and fabric detail
          // that would otherwise soften when the photograph becomes tiny type.
          if (this.highDetail) luminance += (luminance - neighbors) * 0.38;
        }
        const light = clamp((luminance - 0.035) / 0.8, 0, 1) ** (this.fit === 'cover' ? 0.88 : 0.86);
        const glyph = GLYPHS[Math.floor(light * (GLYPHS.length - 1))];
        if (glyph === ' ' || pixels[pixel + 3] < 10) continue;
        const x = gridX + (column + 0.5) * cellWidth;
        const y = gridY + (row + 0.5) * this.cellHeight;
        // Bright values become soft ivory; the shadows stay electric green.
        const red = Math.round((this.fit === 'cover' ? 104 : 84) + light * (this.fit === 'cover' ? 151 : 166));
        const green = Math.round((this.fit === 'cover' ? 144 : 120) + light * (this.fit === 'cover' ? 111 : 130));
        const blue = Math.round((this.fit === 'cover' ? 64 : 36) + light * (this.fit === 'cover' ? 170 : 182));
        const color = `rgb(${red}, ${green}, ${blue})`;
        const alpha = (this.fit === 'cover' ? 0.82 : 0.68) + light * (this.fit === 'cover' ? 0.18 : 0.32);
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        ctx.fillText(glyph, x, y, cellWidth * 1.2);
        const seed = ((row * 374761393 + column * 668265263) >>> 0) % 997;
        // A tilted, uneven wave follows reading order. Every cell gets its own
        // start and settling time, so the image really prints character by character.
        let order;
        if (this.fit === 'cover') {
          // Independent seeded fields launch glyph islands all over the frame.
          // There is deliberately no focal origin, oval, or expanding front.
          const phase = this.patternSeed;
          const islands = 0.5 + Math.sin(column * 0.075 + Math.cos(row * 0.09 + phase) * 2 + phase) * 0.25
            + Math.cos(row * 0.064 + Math.sin(column * 0.087 + phase) * 2 - phase) * 0.25;
          const ribbon = (Math.sin(row * 0.105 + Math.sin(column * 0.06 + phase) * 2.4 + phase) + 1) * 0.5;
          const cluster = islands * 0.62 + ribbon * 0.38;
          order = cluster * 0.88 + (seed / 997) * 0.08 - edgeStrength * 0.035;
        } else {
          order = (row / rows) * 0.77 + (column / columns) * 0.14
            + Math.sin(column * 0.22) * 0.023 + (seed / 997) * 0.045;
        }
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
    // Print all settled cells, but bound the changing decode edge. Very dense
    // phone portraits can have thousands of live cells at once; rotating a
    // subset gives that edge its terminal flicker without a long frame.
    const stride = Math.max(1, Math.ceil(this.activeCells.length / 1800));
    const offset = Math.floor(elapsed / 66) % stride;
    for (let index = offset; index < this.activeCells.length; index += stride) {
      const cell = this.activeCells[index];
      const age = elapsed - cell.start;
      const settling = clamp(age / cell.settle, 0, 1);
      const decoding = settling < 0.72;
      const glyph = decoding ? SCRAMBLE[(cell.seed + Math.floor(age / 42)) % SCRAMBLE.length] : cell.glyph;
      ctx.fillStyle = decoding ? (cell.seed % 4 === 0 ? '#f3ffe3' : '#c8ff7a') : cell.color;
      ctx.globalAlpha = decoding ? 0.86 : cell.alpha;
      // A traveling wave carries each live character into its cell. Its
      // amplitude falls smoothly to zero, leaving the finished face undistorted.
      const amplitude = clamp(width / 40, 8, 16) * (1 - settling) ** 1.2;
      const waveX = Math.sin(elapsed * 0.01 + cell.row * 0.075 + cell.column * 0.12) * amplitude;
      const waveY = Math.cos(elapsed * 0.008 + cell.column * 0.15) * amplitude * 0.8;
      ctx.fillText(glyph, cell.x + waveX, cell.y + waveY, this.cellWidth * 1.2);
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
    // After the scattered print finishes, breathe slowly between pure text and
    // a photographic undertone. One transition takes six seconds in each
    // direction; paused time freezes it, and reduced motion stays pure ASCII.
    const ambientMix = this.autoBlend && this.mode === 'ascii' && progress === 1 && !this.reducedMotion
      ? (1 - Math.cos(Math.max(0, this.time - this.blendStart) * Math.PI / 6000)) * 0.5
      : 0;
    this.blendMix = ambientMix;
    if (this.oldFrame && elapsed < 500) {
      ctx.globalAlpha = 1 - easeOut(elapsed / 500);
      ctx.drawImage(this.oldFrame, 0, 0, width, height);
      ctx.globalAlpha = 1;
    } else {
      this.oldFrame = null;
    }
    ctx.save();
    if (this.mode !== 'ascii' || ambientMix > 0) {
      ctx.save();
      ctx.globalAlpha = this.mode === 'photo' ? easeOut(progress)
        : this.mode === 'blend' ? progress ** 1.8 * 0.78 : ambientMix * 0.6;
      if (this.mode === 'photo') {
        ctx.drawImage(image, this.offsetX, this.offsetY, this.imageWidth, this.imageHeight);
      } else {
        ctx.drawImage(this.photoLayer, 0, 0, width, height);
      }
      ctx.restore();
    }
    if (this.mode !== 'photo') {
      ctx.save();
      ctx.globalAlpha *= this.mode === 'ascii' ? 1 - ambientMix * 0.35 : 0.87;
      if (this.mode === 'blend' || ambientMix > 0) ctx.globalCompositeOperation = 'screen';
      if (progress === 1) {
        ctx.drawImage(this.ascii, 0, 0, width, height);
      } else {
        this.drawConstructing(elapsed);
      }
      ctx.restore();
    }
    // Fullscreen portraits stay luminous edge to edge. Only the small terminal
    // presentation gets a vignette to help its contained image sit in the frame.
    if (this.fit !== 'cover') {
      const vignette = ctx.createLinearGradient(0, this.offsetY, 0, this.offsetY + this.imageHeight);
      vignette.addColorStop(0, 'rgba(8, 11, 8, 0.24)');
      vignette.addColorStop(0.1, 'rgba(8, 11, 8, 0)');
      vignette.addColorStop(0.8, 'rgba(8, 11, 8, 0)');
      vignette.addColorStop(1, 'rgba(8, 11, 8, 0.22)');
      ctx.fillStyle = vignette;
      ctx.fillRect(this.offsetX, this.offsetY, this.imageWidth, this.imageHeight);
    }
    ctx.restore();
    if (ambientMix > 0 && ambientMix < 1) this.drawBlendLine(ambientMix);
    if (!this.reducedMotion && this.playing) {
      this.drawBurst();
    }
    ctx.restore();
    this.reportProgress(progress);
  }

  drawBlendLine(mix) {
    // The line belongs only to the completed image's blend transition. It
    // follows the mix down the screen and back up, disappearing at both ends.
    if (mix < 0.004 || mix > 0.996 || this.reducedMotion) return;
    const { ctx, width, height } = this;
    const y = mix * height;
    const visibility = Math.min(1, mix * 12, (1 - mix) * 12);
    ctx.save();
    const glow = ctx.createLinearGradient(0, y - 14, 0, y + 14);
    glow.addColorStop(0, 'rgba(188, 255, 112, 0)');
    glow.addColorStop(0.5, `rgba(188, 255, 112, ${0.085 * visibility})`);
    glow.addColorStop(1, 'rgba(188, 255, 112, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, y - 14, width, 28);
    ctx.shadowBlur = 7;
    ctx.shadowColor = `rgba(189, 255, 118, ${0.45 * visibility})`;
    ctx.fillStyle = `rgba(202, 255, 142, ${0.72 * visibility})`;
    ctx.fillRect(0, Math.round(y), width, 1);
    ctx.restore();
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
