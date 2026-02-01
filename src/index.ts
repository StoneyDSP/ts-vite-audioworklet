import options from "#options.json";
import { Launch } from "./Launch";

import multiWaveOscProcessorWorkletUrl from "./processors/multi-wave-osc-processor?worker&url";
import whiteNoiseProcessorWorkletUrl from "./processors/white-noise-processor?worker&url";

const scene = {
  "white-noise-processor": () =>
    Launch(whiteNoiseProcessorWorkletUrl, "white-noise-processor", options),
  "multi-wave-osc-processor": () =>
    Launch(
      multiWaveOscProcessorWorkletUrl,
      "multi-wave-osc-processor",
      options
    ),
};

void scene["white-noise-processor"]();
