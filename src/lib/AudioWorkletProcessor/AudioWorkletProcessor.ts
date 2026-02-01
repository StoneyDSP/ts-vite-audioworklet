import { TAudioWorkletProcessor } from "./TAudioWorkletProcessor";

abstract class AudioWorkletProcessor<TIn = unknown, TOut = unknown>
  extends TAudioWorkletProcessor<TIn, TOut>
  implements TAudioWorkletProcessor<TIn, TOut> {}

declare namespace AudioWorkletProcessor {
  export type Message<
    TType extends string = string,
    TPayload = unknown,
  > = TAudioWorkletProcessor.Message<TType, TPayload>;

  export type PortLike<TIn, TOut> = TAudioWorkletProcessor.PortLike<TIn, TOut>;

  export type ParamMap = TAudioWorkletProcessor.ParamMap;
}

export { AudioWorkletProcessor };
