// Spectrogram.ts

const PARAMS: Spectrogram.Params = {
  fftSize: 4096,
  smoothingTimeConstant: 0.0,
  minDecibels: -120,
  maxDecibels: 0,
  freeze: false,
  // pixels to scroll per frame (1 = slow, 2-4 = faster)
  scrollPx: 2,
  // flip vertically so low freqs at bottom (typical spectrogram)
  lowAtBottom: true,
  // background fade (0 = none, 1 = heavy fade). Optional “persistence”.
  fade: 0.0,
};

class Spectrogram {
  constructor(
    ctx: AudioContext,
    parent: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<Spectrogram.Params>
  ) {
    const p: Spectrogram.Params = {
      fftSize: params?.fftSize ?? PARAMS.fftSize,
      smoothingTimeConstant:
        params?.smoothingTimeConstant ?? PARAMS.smoothingTimeConstant,
      minDecibels: params?.minDecibels ?? PARAMS.minDecibels,
      maxDecibels: params?.maxDecibels ?? PARAMS.maxDecibels,
      freeze: params?.freeze ?? PARAMS.freeze,
      scrollPx: params?.scrollPx ?? PARAMS.scrollPx,
      lowAtBottom: params?.lowAtBottom ?? PARAMS.lowAtBottom,
      fade: params?.fade ?? PARAMS.fade,
    };

    this.parent = parent;
    this.cv = canvasEl;

    // Cache context once (important)
    this.g = this.cv.getContext("2d", { alpha: false })!;

    // One analyser is enough for a basic mono spectrogram.
    // If you want stereo, create two analysers and draw two panes.
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = p.fftSize;
    this.analyser.smoothingTimeConstant = p.smoothingTimeConstant;
    this.analyser.minDecibels = p.minDecibels;
    this.analyser.maxDecibels = p.maxDecibels;

    parent.connect(this.analyser);

    // Frequency bins: fftSize/2
    this.binCount = this.analyser.frequencyBinCount;
    this.freqDb = new Float32Array(this.binCount);

    // Params
    this.freeze = p.freeze;
    this.scrollPx = Math.max(1, p.scrollPx | 0 || 1);
    this.lowAtBottom = p.lowAtBottom;
    this.fade = this.clamp01(p.fade);

    this.paletteStyle = "hsl";

    this.minDb = p.minDecibels;
    this.maxDb = p.maxDecibels;

    // Size now + listen for resize
    window.addEventListener("resize", this.onResize);
    this.resize();

    // Start loop
    this.raf = 0;
    this.frame();

    // Optional keys (remove if you want)
    window.addEventListener("keydown", this.onKey);
  }

  // ---------- public API ----------

  public setFreeze(v: boolean): Spectrogram {
    this.freeze = v;
    return this;
  }

  public setFFTSize(size: Spectrogram.FFTSize): Spectrogram {
    this.analyser.fftSize = size as number;
    this.binCount = this.analyser.frequencyBinCount;
    this.freqDb = new Float32Array(this.binCount);
    return this;
  }

  public setFloor(minDb: number): Spectrogram {
    this.minDb = minDb;
    this.analyser.minDecibels = minDb;
    return this;
  }

  public setCeiling(maxDb: number): Spectrogram {
    this.maxDb = maxDb;
    this.analyser.maxDecibels = maxDb;
    return this;
  }

  public setSmoothingTimeConstant(v: number): Spectrogram {
    this.analyser.smoothingTimeConstant = v;
    return this;
  }

  public setScrollPx(px: number): Spectrogram {
    this.scrollPx = Math.max(1, px | 0 || 1);
    return this;
  }

  public setFade(v: number): Spectrogram {
    this.fade = this.clamp01(v);
    return this;
  }

  public setLowAtBottom(v: boolean): Spectrogram {
    this.lowAtBottom = v;
    return this;
  }

  public setPaletteStyle(v: typeof this.paletteStyle): Spectrogram {
    this.paletteStyle = v;
    return this;
  }

  public resize(): void {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);

    if (this.cv.width !== w) this.cv.width = w;
    if (this.cv.height !== h) this.cv.height = h;

    // Fill black once after resize
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.fillStyle = "black";
    this.g.fillRect(0, 0, this.cv.width, this.cv.height);
  }

  public destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKey);

    try {
      this.parent.disconnect(this.analyser);
    } catch {
      // ignore: no logging on audio thread!
    }
    try {
      this.analyser.disconnect();
    } catch {
      // ignore: no logging on audio thread!
    }
  }

  public static createSpectrogram(
    ctx: AudioContext,
    master: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<Spectrogram.Params>
  ): Spectrogram {
    return new Spectrogram(ctx, master, canvasEl, params);
  }

  // ---------- internals ----------

  protected hudPx = 36; // CSS pixels, scaled by dpr in frame()

  protected frame(): void {
    this.raf = requestAnimationFrame(this.onFrame);

    if (!this.freeze) {
      this.analyser.getFloatFrequencyData(this.freqDb);
    }

    const w = this.cv.width;
    const h = this.cv.height;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const hudH = Math.floor(this.hudPx * dpr);
    const specY = hudH;
    const specH = h - hudH;

    // 1) scroll existing image left by scrollPx
    // drawImage is GPU-accelerated in many browsers and very fast.
    // Scroll only the spectrogram region
    this.g.drawImage(
      this.cv,
      0,
      specY,
      w,
      specH, // src rect
      -this.scrollPx,
      specY,
      w,
      specH // dst rect
    );

    // 2) optional fade (persistence / trailing)
    if (this.fade > 0) {
      // fade only the newly exposed strip on the right + optionally whole frame
      // Simple: fade entire frame a bit.
      const alpha = this.fade * 0.25;
      this.g.fillStyle = `rgba(0,0,0,${alpha})`;
      this.g.fillRect(0, specY, w, specH);
    }

    // 3) draw new column(s) on the right
    // We draw scrollPx columns of the same data (cheap “faster time”).
    const x0 = w - this.scrollPx;
    for (let y = 0; y < specH; y++) {
      const t = y / Math.max(1, specH - 1);
      const t2 = this.lowAtBottom ? 1 - t : t;
      const bin = Math.min(
        this.binCount - 1,
        Math.max(0, (t2 * (this.binCount - 1)) | 0)
      );
      const db = this.freqDb[bin]!;
      let v = (db - this.minDb) / Math.max(1e-6, this.maxDb - this.minDb);
      if (v < 0) v = 0;
      else if (v > 1) v = 1;

      const c = (v * 255) | 0;
      // this.g.fillStyle = this.paletteRGB[c]!;
      this.g.fillStyle = this.palettes[this.paletteStyle][c]!;
      this.g.fillRect(x0, specY + y, this.scrollPx, 1);
    }

    // Optional HUD
    // --- HUD: clear the band, then draw text (so it never smears)
    this.g.fillStyle = "black";
    this.g.fillRect(0, 0, w, hudH);

    this.g.save();
    this.g.globalAlpha = 0.9;
    this.g.fillStyle = "white";
    this.g.font = `${Math.max(12, Math.floor(w / 90))}px monospace`;
    this.g.fillText(
      `spectrogram  fft=${this.analyser.fftSize}  bins=${this.binCount}  scroll=${this.scrollPx}px  fade=${this.fade.toFixed(2)}  freeze=${this.freeze ? "on" : "off"}`,
      Math.floor(16 * dpr),
      Math.floor(24 * dpr)
    );
    this.g.restore();
  }

  // Optional quick keys
  protected key(e: KeyboardEvent): void {
    switch (e.key.toLowerCase()) {
      case "f": {
        this.setFreeze((this.freeze = !this.freeze));
        break;
      }
      case "p": {
        this.setPaletteStyle(this.paletteStyle === "hsl" ? "rgb" : "hsl");
        break;
      }
      case "[": {
        this.setScrollPx(this.scrollPx - 1);
        break;
      }
      case "]": {
        this.setScrollPx(this.scrollPx + 1);
        break;
      }
      default: {
        break;
      }
    }
  }

  protected clamp01(x: number): number {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  static makePaletteHSL(): string[] {
    const p = new Array<string>(256);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;

      // "turbo-ish" style without being fancy:
      // hue: 260 (purple/blue) -> 0 (red)
      const hue = 260 * (1 - v);
      const sat = 100;
      const light = 10 + v * 50;

      p[i] = `hsl(${hue}, ${sat}%, ${light}%)`;
    }
    return p;
  }

  static makePaletteRGB(): string[] {
    const p = new Array<string>(256);
    for (let i = 0; i < 256; i++) {
      const t = i / 255; // 0..1

      // piecewise gradient: black -> blue -> cyan -> green -> yellow -> red -> white
      const a = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

      const r = a((t - 0.55) / 0.25) * 255 + a((t - 0.9) / 0.1) * 255;
      const g = a((t - 0.25) / 0.35) * 255 + a((t - 0.85) / 0.15) * 255;
      const b = a((0.35 - t) / 0.35) * 255 + a((t - 0.15) / 0.2) * 180;

      p[i] = `rgb(${r | 0},${g | 0},${b | 0})`;
    }
    return p;
  }

  // ---------- state ----------

  protected readonly parent: AudioNode;
  protected readonly cv: HTMLCanvasElement;
  protected readonly g: CanvasRenderingContext2D;
  protected readonly analyser: AnalyserNode;

  protected raf: number;

  protected binCount: number;
  protected freqDb: Float32Array<ArrayBuffer>;

  protected freeze: boolean;
  protected scrollPx: number;
  protected lowAtBottom: boolean;
  protected fade: number;

  protected minDb: number;
  protected maxDb: number;

  protected palettes: Record<"hsl" | "rgb", string[]> = {
    hsl: Spectrogram.makePaletteHSL(),
    rgb: Spectrogram.makePaletteRGB(),
  };

  protected paletteStyle: "hsl" | "rgb" = "hsl";

  // bound handlers
  private readonly onResize = () => this.resize();
  private readonly onFrame = () => this.frame();
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
}

declare namespace Spectrogram {
  export type Params = {
    fftSize: FFTSize;
    smoothingTimeConstant: number;
    minDecibels: number;
    maxDecibels: number;
    freeze: boolean;
    scrollPx: number;
    lowAtBottom: boolean;
    fade: number;
  };

  export type FFTSize =
    | 32
    | 64
    | 128
    | 256
    | 512
    | 1024
    | 2048
    | 4096
    | 8192
    | 16384
    | 32768;
}

export { Spectrogram };
