let audio: AudioContext | null = null;

/** Browsers only allow sound after a click, so call this from the play button. */
export function unlockSound() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
}

function tone(frequencies: number[], seconds: number) {
  if (!audio) return;
  const ctx = audio;
  frequencies.forEach((frequency, i) => {
    const start = ctx.currentTime + i * (seconds + 0.04);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.01);
  });
}

export const sounds = {
  lesion: () => tone([880, 880], 0.14),
  quality: () => tone([440], 0.25),
  corrected: () => tone([660, 990], 0.1),
};
