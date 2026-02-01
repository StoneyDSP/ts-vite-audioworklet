import { TAudioWorkletProcessorNoAlloc } from "./TAudioWorkletProcessorNoAlloc";

abstract class AudioWorkletProcessorNoAlloc<TIn = unknown, TOut = unknown>
  extends TAudioWorkletProcessorNoAlloc<TIn, TOut>
  implements TAudioWorkletProcessorNoAlloc<TIn, TOut> {}

declare namespace AudioWorkletProcessorNoAlloc {
  export type Message<
    TType extends string = string,
    TPayload = unknown,
  > = TAudioWorkletProcessorNoAlloc.Message<TType, TPayload>;

  export type PortLike<TIn, TOut> = TAudioWorkletProcessorNoAlloc.PortLike<
    TIn,
    TOut
  >;

  export type ParamMap = TAudioWorkletProcessorNoAlloc.ParamMap;
}

export { AudioWorkletProcessorNoAlloc };
