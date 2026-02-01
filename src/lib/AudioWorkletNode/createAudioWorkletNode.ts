export function createAudioWorkletNode(
  context: BaseAudioContext,
  name: string,
  options?: AudioWorkletNodeOptions | undefined
): AudioWorkletNode {
  return new AudioWorkletNode(context, name, options);
}
