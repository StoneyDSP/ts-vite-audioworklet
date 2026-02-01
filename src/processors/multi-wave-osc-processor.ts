/// <reference lib="webworker" />

import { AudioWorkletProcessorNoAlloc } from "../lib/AudioWorkletProcessor";

/**
 * Wave mapping (k-rate param "wave"):
 * 0 = sine
 * 1 = saw
 * 2 = square
 * 3 = triangle
 */
class MultiWaveOscProcessor extends AudioWorkletProcessorNoAlloc<never, never> {
  private phase = 0; // radians

  protected processBlock(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean {
    const outBus = outputs[0];
    if (!outBus || outBus.length === 0) return true;

    // We'll generate into however many output channels exist;
    // for your use-case, configure outputChannelCount: [1].
    const numCh = outBus.length;
    const n = outBus[0]!.length;

    // Params: frequency is often automated => allow a-rate
    const freqArr = parameters["frequency"];
    const gainArr = parameters["gain"];
    const waveArr = parameters["wave"]; // k-rate intended

    const hasFreq = !!freqArr;
    const hasGain = !!gainArr;
    const hasWave = !!waveArr;

    // Cache k-rate wave selector for this block (if automated a-rate, we still handle it)
    for (let i = 0; i < n; i++) {
      const freq = hasFreq
        ? freqArr!.length === 1
          ? freqArr![0]!
          : freqArr![i]!
        : 440;

      const gain = hasGain
        ? gainArr!.length === 1
          ? gainArr![0]!
          : gainArr![i]!
        : 0.2;

      const wave = hasWave
        ? waveArr!.length === 1
          ? waveArr![0]!
          : waveArr![i]!
        : 0;

      // phase increment
      const inc = (2 * Math.PI * freq) / this.sr;

      // Keep phase bounded (fast wrap)
      let p = this.phase + inc;
      if (p >= 2 * Math.PI) p -= 2 * Math.PI;
      this.phase = p;

      // Generate sample
      // NOTE: naive saw/square/triangle alias at high freq — fine for scope learning.
      let s: number;
      const w = (wave + 0.5) | 0; // round-to-int cheap-ish
      switch (w) {
        case 1: {
          // saw: map phase [0..2pi) => [-1..1)
          s = p / Math.PI - 1;
          break;
        }
        case 2: {
          // square
          s = p < Math.PI ? 1 : -1;
          break;
        }
        case 3: {
          // triangle: derive from saw then fold
          // saw in [-1..1)
          const saw = p / Math.PI - 1;
          s = 1 - 2 * Math.abs(saw);
          break;
        }
        case 0:
        default: {
          // sine
          s = Math.sin(p);
          break;
        }
      }

      const y = s * gain;

      // Write to all output channels (usually just 1)
      for (let ch = 0; ch < numCh; ch++) {
        outBus[ch]![i] = y;
      }
    }

    return true;
  }

  static get parameterDescriptors() /**  : AudioParamDescriptor[] */ {
    return [
      {
        name: "frequency",
        defaultValue: 440,
        minValue: 0,
        maxValue: 20000,
        automationRate: "a-rate",
      },
      {
        name: "gain",
        defaultValue: 0.2,
        minValue: 0,
        maxValue: 1,
        automationRate: "a-rate",
      },
      {
        name: "wave",
        defaultValue: 0, // sine
        minValue: 0,
        maxValue: 3,
        automationRate: "k-rate",
      },
    ];
  }
}

void registerProcessor("multi-wave-osc-processor", MultiWaveOscProcessor);
