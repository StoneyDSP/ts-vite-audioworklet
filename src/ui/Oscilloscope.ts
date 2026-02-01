// MARK: - Oscilloscope

const PARAMS: Oscilloscope.Params = {
  mode: "LR",
  fftSize: 32768,
  persistence: 0.25,
  smoothingTimeConstant: 0.0,
  maxDecibels: 12.0,
  minDecibels: -120.0,
  freeze: false,
  triggerEnabled: true,
  triggerLevel: 0.0,
  triggerSource: "L",
};

class Oscilloscope {
  // MARK: - - constructor -
  constructor(
    ctx: AudioContext,
    parent: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<Oscilloscope.Params> | undefined
  ) {
    const mergedParams: Oscilloscope.Params = {
      mode: params?.mode ?? PARAMS.mode,
      fftSize: params?.fftSize ?? PARAMS.fftSize,
      persistence: params?.persistence ?? PARAMS.persistence,
      smoothingTimeConstant:
        params?.smoothingTimeConstant ?? PARAMS.smoothingTimeConstant,
      minDecibels: params?.minDecibels ?? PARAMS.minDecibels,
      maxDecibels: params?.maxDecibels ?? PARAMS.maxDecibels,
      freeze: params?.freeze ?? PARAMS.freeze,
      triggerEnabled: params?.triggerEnabled ?? PARAMS.triggerEnabled,
      triggerLevel: params?.triggerLevel ?? PARAMS.triggerLevel,
      triggerSource: params?.triggerSource ?? PARAMS.triggerSource,
    };

    this.parent = parent;

    this.splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();

    this.analyserL.fftSize = mergedParams.fftSize;
    this.analyserR.fftSize = mergedParams.fftSize;

    // “Integration time”: 0 = none
    this.analyserL.smoothingTimeConstant = mergedParams.smoothingTimeConstant;
    this.analyserR.smoothingTimeConstant = mergedParams.smoothingTimeConstant;

    // Reaper-ish huge dynamic range
    this.analyserL.minDecibels = mergedParams.minDecibels;
    this.analyserR.minDecibels = mergedParams.minDecibels;
    this.analyserL.maxDecibels = mergedParams.maxDecibels;
    this.analyserR.maxDecibels = mergedParams.maxDecibels;

    parent.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);

    // ---- Buffers (float time domain, [-1..+1])
    this.fftSize = this.analyserL.fftSize; // time-domain length for getFloatTimeDomainData
    this.L = new Float32Array(this.fftSize);
    this.R = new Float32Array(this.fftSize);
    this.M = new Float32Array(this.fftSize);
    this.S = new Float32Array(this.fftSize);

    // ---- Canvas
    this.cv = canvasEl;
    window.addEventListener("resize", this.onResize);
    this.resize();

    // ---- Rendering options
    this.mode = mergedParams.mode;

    this.freeze = mergedParams.freeze;

    this.persistence = this.clamp01(mergedParams.persistence);

    this.triggerEnabled = mergedParams.triggerEnabled;
    this.triggerLevel = mergedParams.triggerLevel;
    this.triggerSource = mergedParams.triggerSource;

    // ---- Animation loop
    this.raf = 0;
    this.frame();

    window.addEventListener("keydown", this.onKey);
  }

  // MARK: - - public -

  public setMode(m: Oscilloscope.Mode): Oscilloscope {
    this.mode = m;
    return this;
  }

  public setFreeze(v: boolean): Oscilloscope {
    this.freeze = v;
    return this;
  }

  public setPersistence(a: number): Oscilloscope {
    this.persistence = this.clamp01(a);
    return this;
  }

  public setTriggerEnabled(v: boolean): Oscilloscope {
    this.triggerEnabled = v;
    return this;
  }

  public setTriggerLevel(lvl: number): Oscilloscope {
    this.triggerLevel = this.clamp11(lvl);
    return this;
  }

  public setTriggerSource(src: "L" | "R" | "M"): Oscilloscope {
    this.triggerSource = src;
    return this;
  }

  /**
   *
   * @param size Number of FFT bins
   */
  public setFFTSize(size: Oscilloscope.FFTSize): Oscilloscope {
    this.analyserL.fftSize = size as number;
    this.analyserR.fftSize = size as number;
    this.fftSize = this.analyserL.fftSize;
    this.L = new Float32Array(this.fftSize);
    this.R = new Float32Array(this.fftSize);
    this.M = new Float32Array(this.fftSize);
    this.S = new Float32Array(this.fftSize);
    return this;
  }
  /**
   * low detector threshold
   *
   * @param minDb e.g. -120
   */
  public setFloor(minDb: number): Oscilloscope {
    this.analyserL.minDecibels = minDb;
    this.analyserR.minDecibels = minDb;
    return this;
  }
  /**
   * high detector threshold
   *
   * @param maxDb e.g. 0
   */
  public setCeiling(maxDb: number): Oscilloscope {
    this.analyserL.maxDecibels = maxDb;
    this.analyserR.maxDecibels = maxDb;
    return this;
  }
  /**
   *
   * @param v 0..1 (0 = “integration 0ms-ish”)
   */
  public setSmoothingTimeConstant(v: number): Oscilloscope {
    this.analyserL.smoothingTimeConstant = v;
    this.analyserR.smoothingTimeConstant = v;
    return this;
  }

  public resize() {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (this.cv.width !== w) this.cv.width = w;
    if (this.cv.height !== h) this.cv.height = h;
    g.setTransform(1, 0, 0, 1, 0, 0); // reset
  }

  public destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKey);
    try {
      this.parent.disconnect(this.splitter);
    } catch {
      // ignore - no logging on audio thread!
    }
    try {
      this.splitter.disconnect();
    } catch {
      // ignore - no logging on audio thread!
    }
  }

  // MARK: - - protected -

  protected computeMidSide(): void {
    for (let i = 0; i < this.fftSize; i++) {
      const l = this.L[i]!;
      const r = this.R[i]!;
      this.M[i] = 0.5 * (l + r);
      this.S[i] = 0.5 * (l - r);
    }
  }

  protected findTriggerIndex(buf: Float32Array, level: number): number {
    // Find a rising-edge crossing of "level"
    // Start somewhere early so we get a full window after the trigger.
    // We’ll search up to n/2 for stability.
    const limit = Math.floor(this.fftSize / 2);
    for (let i = 1; i < limit; i++) {
      const a = buf[i - 1]!;
      const b = buf[i]!;
      if (a < level && b >= level) return i;
    }
    return 0;
  }

  protected clearOrFade(): void {
    const g = this.cv.getContext("2d", { alpha: false })!;

    // Convert persistence (0..1) to overlay alpha.
    // 0 => hard clear (alpha=1)
    // 1 => very slow fade (alpha ~ 0.03)
    const p = this.clamp01(this.persistence);
    const overlayAlpha = p === 0 ? 1 : 0.03 + (1 - p) * 0.35; // tweakable
    g.fillStyle = `rgba(0,0,0,${overlayAlpha})`;
    g.fillRect(0, 0, this.cv.width, this.cv.height);
  }

  protected drawGrid(): void {
    const g = this.cv.getContext("2d", { alpha: false })!;

    // Simple faint grid
    g.save();
    g.globalAlpha = 0.15;
    g.strokeStyle = "white";
    g.lineWidth = 1;

    const w = this.cv.width;
    const h = this.cv.height;

    g.beginPath();
    // vertical mid
    g.moveTo(w / 2, 0);
    g.lineTo(w / 2, h);
    // horizontal mid
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);

    // quarters
    g.moveTo(w / 4, 0);
    g.lineTo(w / 4, h);
    g.moveTo((3 * w) / 4, 0);
    g.lineTo((3 * w) / 4, h);

    g.moveTo(0, h / 4);
    g.lineTo(w, h / 4);
    g.moveTo(0, (3 * h) / 4);
    g.lineTo(w, (3 * h) / 4);

    g.stroke();
    g.restore();
  }

  protected drawWave(
    buf: Float32Array,
    yCenter: number,
    yScale: number,
    start: number
  ) {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const w = this.cv.width;
    const slice = w / (this.fftSize - 1);

    g.beginPath();
    for (let i = 0; i < this.fftSize; i++) {
      const v = buf[(start + i) % this.fftSize]!;
      const x = i * slice;
      const y = yCenter - v * yScale;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  protected drawXY(
    xBuf: Float32Array,
    yBuf: Float32Array,
    scale: number
  ): void {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const w = this.cv.width;
    const h = this.cv.height;
    const cx = w / 2;
    const cy = h / 2;

    g.beginPath();
    for (let i = 0; i < this.fftSize; i++) {
      const x = cx + xBuf[i]! * scale;
      const y = cy - yBuf[i]! * scale;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  protected frame() {
    const g = this.cv.getContext("2d", { alpha: false })!;

    this.raf = requestAnimationFrame(this.onFrame);

    if (!this.freeze) {
      this.analyserL.getFloatTimeDomainData(this.L);
      this.analyserR.getFloatTimeDomainData(this.R);
      this.computeMidSide();
    }

    this.clearOrFade();
    this.drawGrid();

    // Trace style
    g.lineWidth = Math.max(1, Math.floor(this.cv.width / 800));
    g.strokeStyle = "lime";
    g.globalAlpha = 1;

    const w = this.cv.width;
    const h = this.cv.height;

    const triggerBuf =
      this.triggerSource === "L"
        ? this.L
        : this.triggerSource === "R"
          ? this.R
          : this.M;

    const start =
      this.triggerEnabled && this.mode !== "XY" && this.mode !== "MS_XY"
        ? this.findTriggerIndex(triggerBuf, this.clamp11(this.triggerLevel))
        : 0;

    if (this.mode === "LR") {
      // Two traces: L on upper half, R on lower half
      const yScale = h * 0.22;
      this.drawWave(this.L, h * 0.33, yScale, start);
      g.strokeStyle = "cyan";
      this.drawWave(this.R, h * 0.67, yScale, start);
    } else if (this.mode === "L+R") {
      // Sum/Mid
      const yScale = h * 0.4;
      this.drawWave(this.M, h * 0.5, yScale, start);
    } else if (this.mode === "L-R") {
      // Diff/Side
      const yScale = h * 0.4;
      this.drawWave(this.S, h * 0.5, yScale, start);
    } else if (this.mode === "XY") {
      // Lissajous: X=L, Y=R
      const scale = Math.min(w, h) * 0.45;
      this.drawXY(this.L, this.R, scale);
    } else if (this.mode === "MS_XY") {
      // X=Mid, Y=Side
      const scale = Math.min(w, h) * 0.45;
      this.drawXY(this.M, this.S, scale);
    }

    // Basic HUD
    g.save();
    g.globalAlpha = 0.8;
    g.fillStyle = "white";
    g.font = `${Math.max(12, Math.floor(this.cv.width / 90))}px monospace`;
    g.fillText(
      `mode=${this.mode}  freeze=${this.freeze ? "on" : "off"}  persistence=${this.persistence.toFixed(
        2
      )}  trigger=${this.triggerEnabled ? "on" : "off"} ${this.triggerSource}@${this.triggerLevel.toFixed(
        2
      )}`,
      16,
      28
    );
    g.restore();
  }

  // ---- Optional quick keyboard controls (feel free to remove)
  protected key(e: KeyboardEvent) {
    switch (e.key.toLowerCase()) {
      case "1": {
        this.setMode("LR");
        break;
      }
      case "2": {
        this.setMode("L+R");
        break;
      }
      case "3": {
        this.setMode("L-R");
        break;
      }
      case "4": {
        this.setMode("XY");
        break;
      }
      case "5": {
        this.setMode("MS_XY");
        break;
      }
      case "f": {
        this.setFreeze((this.freeze = !this.freeze));
        break;
      }
      case "t": {
        this.setTriggerEnabled((this.triggerEnabled = !this.triggerEnabled));
        break;
      }
      case "[": {
        this.setPersistence(this.clamp01(this.persistence - 0.05));
        break;
      }
      case "]": {
        this.setPersistence(this.clamp01(this.persistence + 0.05));
        break;
      }
      default: {
        break;
      }
    }
  }

  // ---- Buffers (float time domain, [-1..+1])
  protected fftSize: number; // time-domain length for getFloatTimeDomainData
  protected L: Float32Array<ArrayBuffer>;
  protected R: Float32Array<ArrayBuffer>;
  protected M: Float32Array<ArrayBuffer>;
  protected S: Float32Array<ArrayBuffer>;

  // ---- Controls
  protected mode: Oscilloscope.Mode = "LR";
  protected freeze = false;
  // persistence implemented by drawing a translucent black over the frame
  // alpha here is "fade strength": higher => more persistence (slower fade).
  // We'll convert to a suitable overlay alpha each frame.
  protected persistence = 0.25; // 0..1

  // Triggering for time-domain modes
  protected triggerEnabled = true;
  protected triggerLevel = 0.0; // zero-cross by default
  protected triggerSource: "L" | "R" | "M" = "L";

  // ---- Animation
  protected raf: number;

  protected readonly parent: AudioNode;

  // ---- Helpers
  protected clamp01(x: number) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }
  protected clamp11(x: number) {
    return x < -1 ? -1 : x > 1 ? 1 : x;
  }

  /**
   *
   */
  protected readonly splitter: ChannelSplitterNode;
  /**
   *
   */
  protected readonly analyserL: AnalyserNode;
  /**
   *
   */
  protected readonly analyserR: AnalyserNode;
  /**
   *
   */
  protected readonly cv: HTMLCanvasElement;

  // MARK: - - private -

  private readonly onResize = () => this.resize();

  private readonly onFrame = () => this.frame();

  private readonly onKey = (e: KeyboardEvent) => this.key(e);

  public static createOscilloscope(
    ctx: AudioContext,
    master: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<Oscilloscope.Params>
  ): Oscilloscope {
    return new Oscilloscope(ctx, master, canvasEl, params);
  }
}

declare namespace Oscilloscope {
  export type Params = {
    fftSize: FFTSize;
    smoothingTimeConstant: number;
    minDecibels: number;
    maxDecibels: number;
    mode: Mode;
    persistence: number;
    // Triggering for time-domain modes
    freeze: boolean;
    triggerEnabled: boolean;
    triggerLevel: number; // zero-cross by default
    triggerSource: "L" | "R" | "M";
  };
  /**
   * - "M" - Mid only
   * - "LR" - overlay L/R
   */
  export type Mode = "LR" | "L+R" | "L-R" | "XY" | "MS_XY";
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

export { Oscilloscope };
