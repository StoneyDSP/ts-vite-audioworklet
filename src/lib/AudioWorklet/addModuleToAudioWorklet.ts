export async function addModuleToAudioWorklet(
  audioWorklet: AudioWorklet,
  moduleURL: string | URL,
  options?: WorkletOptions | undefined
): Promise<void> {
  return audioWorklet.addModule(moduleURL, options);
}
