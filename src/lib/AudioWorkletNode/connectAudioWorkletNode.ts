export function connectAudioWorkletNode(
  sourceNode: AudioWorkletNode,
  destinationNode: AudioNode,
  output?: number | undefined,
  input?: number | undefined
): AudioNode {
  return sourceNode.connect(destinationNode, output, input);
}
