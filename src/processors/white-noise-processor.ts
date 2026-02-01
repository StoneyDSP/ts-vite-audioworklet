/// <reference lib="webworker" />

import { AudioWorkletProcessorNoAlloc } from "../lib/AudioWorkletProcessor";

class WhiteNoiseProcessor extends AudioWorkletProcessorNoAlloc<never, never> {
  protected processBlock(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean {
    const inBus: Float32Array<ArrayBufferLike>[] = inputs[0] ?? [];
    const outBus: Float32Array<ArrayBufferLike>[] = outputs[0] ?? [];

    // noise amount (customGain param)
    const noiseAmtArr: Float32Array<ArrayBufferLike> | undefined =
      parameters["customGain"];
    // if not provided, default to 0 (no noise)
    const hasNoiseAmt: boolean = !!noiseAmtArr;

    const numCh: number = outBus.length;
    for (let ch: number = 0; ch < numCh; ch++) {
      const out: Float32Array<ArrayBufferLike> = outBus[ch]!;
      const input: Float32Array<ArrayBufferLike> | null = inBus[ch] ?? null;

      for (let i: number = 0; i < out.length; i++) {
        const dry: number = input ? input[i]! : 0;

        const noiseAmt: number = hasNoiseAmt
          ? noiseAmtArr!.length === 1
            ? noiseAmtArr![0]!
            : noiseAmtArr![i]!
          : 0;

        const noise: number = (Math.random() * 2 - 1) * noiseAmt;

        out[i] = dry + noise;
      }
    }

    return true;
  }

  static get parameterDescriptors() {
    return [
      {
        name: "customGain",
        defaultValue: 1.0, // for an effect, default “no noise” is nicer
        minValue: 0.0,
        maxValue: 1.0,
        automationRate: "a-rate",
      },
    ];
  }
}

declare namespace WhiteNoiseProcessor {}

registerProcessor("white-noise-processor", WhiteNoiseProcessor);
