export function createAudioContext(
  contextOptions?: AudioContextOptions | undefined
): AudioContext {
  return new AudioContext(contextOptions);
}
