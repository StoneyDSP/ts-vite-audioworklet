const PARAMS: SpectrumAnalyser.Params = {
  mode: "LR",
  fftSize: 32768,
  smoothingTimeConstant: 0.0,
  maxDecibels: 0.0,
  minDecibels: -450.0,
  persistence: 0.0,
};

class SpectrumAnalyser {
  constructor(
    ctx: AudioContext,
    parent: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<SpectrumAnalyser.Params> | undefined
  ) {
    const mergedParams: SpectrumAnalyser.Params = {
      mode: params?.mode ?? PARAMS.mode,
      fftSize: params?.fftSize ?? PARAMS.fftSize,
      smoothingTimeConstant:
        params?.smoothingTimeConstant ?? PARAMS.smoothingTimeConstant,
      maxDecibels: params?.maxDecibels ?? PARAMS.maxDecibels,
      minDecibels: params?.minDecibels ?? PARAMS.minDecibels,
      persistence: params?.persistence ?? PARAMS.persistence,
    };

    this.parent = parent;

    this.splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();

    this.mode = mergedParams.mode;

    // Start with something reasonable; user can change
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

    this.persistence = this.clamp01(mergedParams.persistence);

    parent.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);

    // ---- Data buffers
    this.binCount = this.analyserL.frequencyBinCount;
    this.dBL = new Float32Array(this.binCount);
    this.dBR = new Float32Array(this.binCount);
    this.dBM = new Float32Array(this.binCount);

    // ---- Canvas
    this.cv = canvasEl;

    window.addEventListener("resize", this.onResize);
    this.resize();

    // ---- Animation
    this.raf = 0;
    this.frame();
  }

  /// PUBLIC

  /**
   *
   */
  public resize(): void {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (this.cv.width !== w) this.cv.width = w;
    if (this.cv.height !== h) this.cv.height = h;
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  /**
   *
   * @param mode `"LR"` or `"M"`
   */
  public setMode(mode: SpectrumAnalyser.Mode): SpectrumAnalyser {
    this.mode = mode;
    return this;
  }
  /**
   *
   * @param freeze freezes the spectrum analyzer's display while `true`
   */
  public setFreeze(freeze: boolean): SpectrumAnalyser {
    this.freeze = freeze;
    return this;
  }
  /**
   *
   * @param alpha01 0 hard clear, 1 lots of persistence
   */
  public setPersistence(alpha01: number): SpectrumAnalyser {
    this.persistence = this.clamp01(alpha01);
    return this;
  }
  /**
   *
   * @param size Number of FFT bins
   */
  public setFFTSize(size: SpectrumAnalyser.FFTSize): SpectrumAnalyser {
    this.analyserL.fftSize = size as number;
    this.analyserR.fftSize = size as number;
    this.binCount = this.analyserL.frequencyBinCount;
    this.dBL = new Float32Array(this.binCount);
    this.dBR = new Float32Array(this.binCount);
    this.dBM = new Float32Array(this.binCount);
    return this;
  }
  /**
   * low detector threshold
   *
   * @param minDb e.g. -120
   */
  public setFloor(minDb: number): SpectrumAnalyser {
    this.analyserL.minDecibels = minDb;
    this.analyserR.minDecibels = minDb;
    return this;
  }
  /**
   * high detector threshold
   *
   * @param maxDb e.g. 0
   */
  public setCeiling(maxDb: number): SpectrumAnalyser {
    this.analyserL.maxDecibels = maxDb;
    this.analyserR.maxDecibels = maxDb;
    return this;
  }
  /**
   *
   * @param v 0..1 (0 = “integration 0ms-ish”)
   */
  public setSmoothingTimeConstant(v: number): SpectrumAnalyser {
    this.analyserL.smoothingTimeConstant = v;
    this.analyserR.smoothingTimeConstant = v;
    return this;
  }
  /**
   *
   */
  public destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);

    try {
      this.parent.disconnect(this.splitter);
    } catch (e) {
      console.error(e);
    }
    try {
      this.splitter.disconnect();
    } catch (e) {
      console.error(e);
    }
  }

  /// PROTECTED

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

  // ---- Data buffers
  protected binCount: number;
  protected dBL: Float32Array<ArrayBuffer>;
  protected dBR: Float32Array<ArrayBuffer>;
  protected dBM: Float32Array<ArrayBuffer>;

  // ---- Controls
  protected mode: SpectrumAnalyser.Mode = "M";
  protected freeze = false;
  protected persistence = 0.25; // 0..1 (higher = more persistence)

  // ---- Animation
  protected raf: number;

  protected readonly parent: AudioNode;

  /**
   *
   */
  protected clamp01(x: number) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  /**
   *
   */
  protected clearOrFade() {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const p = this.clamp01(this.persistence);
    const overlayAlpha = p === 0 ? 1 : 0.03 + (1 - p) * 0.35;
    g.fillStyle = `rgba(0,0,0,${overlayAlpha})`;
    g.fillRect(0, 0, this.cv.width, this.cv.height);
  }

  /**
   *
   */
  protected drawGrid() {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const w = this.cv.width;
    const h = this.cv.height;

    g.save();
    g.globalAlpha = 0.15;
    g.strokeStyle = "white";
    g.lineWidth = 1;

    // Horizontal dB lines (10 divisions)
    g.beginPath();
    for (let i = 1; i < 10; i++) {
      const y = (h * i) / 10;
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
    g.stroke();

    // Vertical lines (roughly log-ish markers for feel, not “true” tick labels)
    g.beginPath();
    const cols = 12;
    for (let i = 1; i < cols; i++) {
      const x = (w * i) / cols;
      g.moveTo(x, 0);
      g.lineTo(x, h);
    }
    g.stroke();

    g.restore();
  }

  /**
   *
   */
  protected recomputeMid() {
    for (let i = 0; i < this.binCount; i++) {
      // Convert dB -> linear, average, back to dB.
      // This makes “M” behave more like summing energies rather than averaging
      // dB numbers.
      const lLin = Math.pow(10, this.dBL[i]! / 20);
      const rLin = Math.pow(10, this.dBR[i]! / 20);
      const mLin = 0.5 * (lLin + rLin);
      this.dBM[i] = 20 * Math.log10(Math.max(1e-20, mLin));
    }
  }

  /**
   *
   */
  protected dbToY(db: number, minDb: number, maxDb: number, h: number): number {
    // minDb at bottom, maxDb at top
    const t = (db - minDb) / (maxDb - minDb);
    const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
    return h - clamped * h;
  }

  /**
   *
   */
  protected binToXLog(i: number, binCountLocal: number, w: number): number {
    // Log-ish frequency axis mapping without computing actual Hz per bin:
    // map i in [1..N-1] to log space.
    // i=0 is DC; we’ll start at 1.
    const x = Math.log10(1 + i) / Math.log10(binCountLocal);
    return x * w;
  }

  protected drawTrace(dbArr: Float32Array, strokeStyle: string) {
    const g = this.cv.getContext("2d", { alpha: false })!;

    const w = this.cv.width;
    const h = this.cv.height;
    const minDb = this.analyserL.minDecibels;
    const maxDb = this.analyserL.maxDecibels;

    g.strokeStyle = strokeStyle;
    g.lineWidth = Math.max(1, Math.floor(w / 900));
    g.beginPath();

    // Skip DC bin for nicer plots
    for (let i = 1; i < this.binCount; i++) {
      const x = this.binToXLog(i, this.binCount, w);
      const y = this.dbToY(dbArr[i]!, minDb, maxDb, h);
      if (i === 1) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  protected frame() {
    const g = this.cv.getContext("2d", { alpha: false })!;

    this.raf = requestAnimationFrame(this.onFrame);

    if (!this.freeze) {
      this.analyserL.getFloatFrequencyData(this.dBL);
      this.analyserR.getFloatFrequencyData(this.dBR);
      this.recomputeMid();
    }

    this.clearOrFade();
    this.drawGrid();

    // Traces
    if (this.mode === "M") {
      this.drawTrace(this.dBM, "lime");
    } else {
      this.drawTrace(this.dBL, "lime");
      this.drawTrace(this.dBR, "cyan");
    }

    // HUD
    g.save();
    g.globalAlpha = 0.85;
    g.fillStyle = "white";
    g.font = `${Math.max(12, Math.floor(this.cv.width / 90))}px monospace`;
    g.fillText(
      `spectrum mode=${this.mode} freeze=${this.freeze ? "on" : "off"} fft=${this.analyserL.fftSize} floor=${this.analyserL.minDecibels}dB ceiling=${this.analyserL.maxDecibels}dB smooth=${this.analyserL.smoothingTimeConstant.toFixed(
        2
      )} persistence=${this.persistence.toFixed(2)}`,
      16,
      28
    );
    g.restore();
  }

  private readonly onResize = () => this.resize();

  private readonly onFrame = () => this.frame();

  public static createSpectrumAnalyser(
    ctx: AudioContext,
    master: AudioNode,
    canvasEl: HTMLCanvasElement,
    params?: Partial<SpectrumAnalyser.Params>
  ): SpectrumAnalyser {
    return new SpectrumAnalyser(ctx, master, canvasEl, params);
  }
}

declare namespace SpectrumAnalyser {
  export type Params = {
    fftSize: FFTSize;
    smoothingTimeConstant: number;
    minDecibels: number;
    maxDecibels: number;
    mode: Mode;
    persistence: number;
  };
  /**
   * - "M" - Mid only
   * - "LR" - overlay L/R
   */
  export type Mode = "M" | "LR";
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

export { SpectrumAnalyser };
