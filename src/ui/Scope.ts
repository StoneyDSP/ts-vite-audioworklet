abstract class Scope {
  constructor(
    ctx: AudioContext,
    parent: AudioNode,
    canvasEl: HTMLCanvasElement,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _params?: Partial<Scope.Params> | undefined
  ) {
    this.parent = parent;
    this.analysers = new Array<AnalyserNode>();

    this.splitter = ctx.createChannelSplitter(this.numChannels);
    for (let i = 0; i < this.numChannels; i++) {
      this.analysers[i] = ctx.createAnalyser();
      this.splitter.connect(this.analysers[i]!, i);
    }

    parent.connect(this.splitter);

    // ---- Canvas
    this.cv = canvasEl;

    if (this.resize) {
      window.addEventListener("resize", this.onResize);
      this.resize();
    }

    // ---- Animation
    if (this.frame) {
      this.raf = 0;
      this.frame();
    }
  }

  protected numChannels = 0;

  /**
   *
   */
  public resize?: (() => void) | undefined = undefined;

  protected readonly onResize = () => this.resize?.();

  /**
   *
   */
  public frame?: (() => void) | undefined = undefined;

  protected readonly onFrame = () => this.frame?.();

  // ---- Animation
  protected raf: number = 0;

  protected readonly parent: AudioNode;
  /**
   *
   */
  protected readonly splitter: ChannelSplitterNode;
  /**
   *
   */
  protected readonly analysers: AnalyserNode[];
  /**
   *
   */
  protected readonly cv: HTMLCanvasElement;
}

declare namespace Scope {
  export type Params = {
    fftSize: FFTSize;
    smoothingTimeConstant: number;
    minDecibels: number;
    maxDecibels: number;
    persistence: number;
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

export { Scope as default, Scope };
