/** A quiet original ambient score, or a selected audio file, with bounded autoplay attempts. */
export class Soundtrack {
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange;
    this._source = null;
    this._label = 'Original ambient';
    this._playing = false;
    this._intentPlaying = false;
    this._destroyed = false;
    this._operation = 0;
    this._context = null;
    this._audio = null;
    this._voices = new Set();
    this._chordIndex = 0;
    this._chimeIndex = 0;
    this._visibilityHandler = () => {
      if (document.hidden) this.pause();
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  get playing() { return this._playing; }
  get source() { return this._source; }

  async play() {
    return this._startPlayback(false);
  }

  /** Browsers may require a first tap. Failure stays quiet and resolves within 250 ms. */
  async tryAutoplay() {
    if (this._destroyed || document.hidden) return false;
    if (this._playing) return true;
    let timer;
    const request = this._startPlayback(true);
    const operation = this._operation;
    const started = await Promise.race([
      request.then(() => this._playing, () => false),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), 250); }),
    ]);
    clearTimeout(timer);
    // Do not cancel a newer source/play request or a gesture that is already unlocking audio.
    if (!started && !this._playing && operation === this._operation && this._userPlaybackOperation !== operation) this.pause();
    return this._playing;
  }

  async _startPlayback(silent) {
    if (this._destroyed) throw new Error('This soundtrack has been closed.');
    if (this._playing) return;
    if (document.hidden) return;
    if (this._playPromise) {
      const pending = this._playPromise;
      if (!silent) this._userPlaybackOperation = this._operation;
      if (!this._audio && this._context?.state === 'suspended') {
        // A blocked automatic resume can stay pending. Retry while the user gesture is active.
        clearTimeout(this._suspendTimer);
        try { await this._context.resume(); } catch (error) {
          if (!silent) this._emit(error);
          throw error;
        }
      }
      return pending;
    }
    const operation = ++this._operation;
    if (!silent) this._userPlaybackOperation = operation;
    this._intentPlaying = true;
    const request = (async () => {
      try {
        if (this._audio) {
          await this._audio.play();
        } else {
          this._prepareAmbient();
          clearTimeout(this._suspendTimer);
          await this._context.resume();
        }
        if (operation !== this._operation || this._destroyed || document.hidden) {
          if (!this._intentPlaying) this._silence();
          return;
        }
        this._playing = true;
        if (!this._audio) {
          const now = this._context.currentTime;
          this._master.gain.cancelScheduledValues(now);
          this._master.gain.setValueAtTime(0, now);
          this._master.gain.linearRampToValueAtTime(0.7, now + 1.8);
          this._nextChord = now + 0.08;
          this._nextChime = now + 1.4;
          this._schedule();
        }
        this._emit();
      } catch (error) {
        if (operation === this._operation) {
          this._playing = false;
          this._intentPlaying = false;
          this._silence();
          this._emit(silent ? null : error);
          throw error;
        }
      }
    })();
    this._playPromise = request;
    try {
      await request;
    } finally {
      if (this._playPromise === request) this._playPromise = null;
    }
  }

  pause() {
    if (this._destroyed) return;
    ++this._operation;
    this._playPromise = null;
    this._intentPlaying = false;
    this._playing = false;
    this._silence();
    this._emit();
  }

  /** Switching a source leaves it paused. Pass null to return to the ambient score. */
  async setSource(src, label) {
    if (this._destroyed) throw new Error('This soundtrack has been closed.');
    this.pause();
    this._releaseAudio();
    this._source = src ? String(src) : null;
    this._label = label || (this._source ? 'Your soundtrack' : 'Original ambient');
    if (this._source) {
      const audio = new Audio();
      audio.loop = true;
      audio.volume = 0.35;
      audio.preload = 'metadata';
      this._audioErrorHandler = () => {
        if (audio !== this._audio || this._destroyed) return;
        this._intentPlaying = false;
        this._playing = false;
        this._emit(new Error('This song could not be loaded. Try another audio file.'));
      };
      this._audioPauseHandler = () => {
        if (audio !== this._audio || !this._playing) return;
        this._playing = false;
        this._intentPlaying = false;
        this._emit();
      };
      audio.addEventListener('error', this._audioErrorHandler);
      audio.addEventListener('pause', this._audioPauseHandler);
      audio.src = this._source;
      this._audio = audio;
    }
    this._emit();
  }

  destroy() {
    if (this._destroyed) return;
    this.pause();
    this._destroyed = true;
    this._releaseAudio();
    clearTimeout(this._suspendTimer);
    document.removeEventListener('visibilitychange', this._visibilityHandler);
    if (this._context && this._context.state !== 'closed') this._context.close().catch(() => {});
    this._voices.clear();
    this.onChange = () => {};
  }

  _emit(error = null) {
    this.onChange({ playing: this._playing, source: this._source, label: this._label, error });
  }

  _releaseAudio() {
    if (!this._audio) return;
    this._audio.removeEventListener('error', this._audioErrorHandler);
    this._audio.removeEventListener('pause', this._audioPauseHandler);
    this._audio.pause();
    this._audio.removeAttribute('src');
    this._audio.load();
    this._audio = null;
  }

  _prepareAmbient() {
    if (this._context) return;
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Ambient sound is unavailable in this browser. You can choose a music file instead.');
    this._context = new AudioContextClass();
    this._master = this._context.createGain();
    this._master.gain.value = 0;
    const filter = this._context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.45;
    this._master.connect(filter);
    filter.connect(this._context.destination);
  }

  _schedule() {
    if (!this._playing || this._audio || this._destroyed) return;
    const now = this._context.currentTime;
    // Cmaj7 → Am7 → Fmaj7 → G6: slow, overlapping envelopes without a sharp attack.
    const chords = [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59]];
    const melody = [76, 79, 83, 79, 81, 76, 72, 76, 77, 81, 84, 81, 79, 74, 71, 74];
    while (this._nextChord < now + 1) {
      const chord = chords[this._chordIndex++ % chords.length];
      chord.forEach((midi, index) => {
        this._tone(midi, this._nextChord + index * 0.14, 7.7, 0.033, index % 2 ? 'sine' : 'triangle', 1.5);
      });
      this._nextChord += 7;
    }
    while (this._nextChime < now + 1) {
      this._tone(melody[this._chimeIndex++ % melody.length], this._nextChime, 3.1, 0.026, 'sine', 0.13);
      this._nextChime += 1.75;
    }
    this._scheduler = setTimeout(() => this._schedule(), 250);
  }

  _tone(midi, start, duration, volume, type, attack) {
    const oscillator = this._context.createOscillator();
    const envelope = this._context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = 440 * (2 ** ((midi - 69) / 12));
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(this._master);
    this._voices.add(oscillator);
    oscillator.onended = () => {
      this._voices.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.1);
  }

  _silence() {
    clearTimeout(this._scheduler);
    this._audio?.pause();
    if (!this._context || this._context.state === 'closed') return;
    const now = this._context.currentTime;
    this._master.gain.cancelScheduledValues(now);
    this._master.gain.setTargetAtTime(0, now, 0.035);
    for (const voice of this._voices) {
      try { voice.stop(now + 0.15); } catch { /* An ended voice needs no further cleanup. */ }
    }
    clearTimeout(this._suspendTimer);
    this._suspendTimer = setTimeout(() => {
      if (!this._intentPlaying && this._context.state === 'running') this._context.suspend().catch(() => {});
    }, 180);
  }
}
