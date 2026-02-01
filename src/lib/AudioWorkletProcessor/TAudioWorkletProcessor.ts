/// <reference lib="webworker" />
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Typed base class for AudioWorkletProcessor.
 *
 * @template TIn  Messages received from main thread
 * @template TOut Messages sent to main thread
 */
abstract class TAudioWorkletProcessor<TIn = unknown, TOut = unknown>
  extends AudioWorkletProcessor
  implements AudioWorkletProcessor
{
  declare readonly port: TAudioWorkletProcessor.PortLike<TIn, TOut>;

  /** Cached sample rate (global `sampleRate`) */
  protected readonly sr: number = sampleRate;

  /** Current block size (typically 128, but do not assume forever) */
  protected _blockSize: number = 128;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(_options?: AudioWorkletNodeOptions) {
    super();

    // Bind once; no per-block allocations.
    this.port.onmessage = (ev) => this.onMessage(ev.data);

    this.onInit();
  }

  /**
   * Called once after construction.
   * Use for initializing internal state only (no async).
   */
  protected onInit(): void {
    // default no-op
  }

  /**
   * Handle messages from the main thread.
   * Keep it lightweight; avoid allocations.
   *
   * @param msg
   */
  protected onMessage(
    // @ts-expect-error ts(6133)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    msg: TIn
  ): void {
    // default no-op
  }

  /**
   * Send a typed message to the main thread.
   *
   * @param msg
   * @param transfer
   */
  protected post(msg: TOut, transfer?: Transferable[]): void {
    // Avoid creating arrays unless caller provides one.
    this.port.postMessage(msg, transfer as any);
  }

  /**
   * Get a parameter value for this sample index.
   * If the param is k-rate (length 1), returns the single value.
   * If a-rate, returns the per-sample value.
   *
   * @param params
   * @param name
   * @param i
   */
  protected param(
    params: TAudioWorkletProcessor.ParamMap,
    name: string,
    i: number
  ): number {
    const arr = params[name];
    if (!arr) return 0;
    return arr.length === 1 ? arr[0]! : arr[i]!;
  }

  /**
   * Get a k-rate parameter value (first element).
   *
   * @param params
   * @param name
   * @param fallback
   */
  protected kparam(
    params: TAudioWorkletProcessor.ParamMap,
    name: string,
    fallback = 0
  ): number {
    const arr = params[name];
    if (!arr || arr.length === 0) return fallback;
    return arr[0]!;
  }

  /**
   * Process audio. Prefer overriding `processBlock` instead of `process`.
   * Return false to stop the processor.
   *
   * @param inputs
   * @param outputs
   * @param parameters
   */
  finalProcess(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: TAudioWorkletProcessor.ParamMap
  ): boolean {
    // Update block size from first output channel length if available.
    const out0 = outputs[0]?.[0];
    if (out0) this._blockSize = out0.length;

    return this.processBlock(inputs, outputs, parameters);
  }

  /**
   * Override this for DSP.
   *
   * @param inputs
   * @param outputs
   * @param parameters
   */
  protected abstract processBlock(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: TAudioWorkletProcessor.ParamMap
  ): boolean;

  /**
   * IMPORTANT: we override `process()` but forward into `finalProcess()`
   * to keep all subclasses consistent.
   *
   * @param inputs
   * @param outputs
   * @param parameters
   */
  protected process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: TAudioWorkletProcessor.ParamMap
  ): boolean {
    // // `parameters` from the runtime is a plain object; normalize to Map once per block.
    // // This DOES allocate a Map each block. If you want *zero allocations*,
    // // skip Map conversion and keep the Record form in your base class.
    // //
    // // For most experiments it’s fine. For ultra-hard RT purity, use
    // // TAudioWorkletProcessor instead...
    // const map: TAudioWorkletProcessor.ParamMap = new Map(
    //   Object.entries(parameters)
    // );
    // return this.finalProcess(inputs, outputs, map);
    return this.finalProcess(inputs, outputs, parameters);
  }
}

declare namespace TAudioWorkletProcessor {
  /**
   * NOTE: This file is intended to be compiled/bundled into your AudioWorklet module.
   *
   * Real-time rules (treat as hard constraints):
   * - No allocation in process() (avoid new arrays/objects, avoid closures).
   * - No await, no timers, no DOM, no console spam.
   * - Keep branching minimal; keep per-sample math predictable.
   */

  export type Message<TType extends string = string, TPayload = unknown> = {
    /**
     *
     */
    type: TType;
    /**
     *
     */
    payload?: TPayload;
  };

  export type PortLike<TIn, TOut> = MessagePort & {
    /**
     * Send to main thread
     */
    postMessage(message: TOut, transfer?: Transferable[]): void;
    /**
     * Receive from main thread
     */
    onmessage: ((this: MessagePort, ev: MessageEvent<TIn>) => any) | null;
  };

  export type ParamMap = Record<string, Float32Array>;
}

export { TAudioWorkletProcessor };
