// All sound is synthesized with WebAudio: no audio files. A tiny step sequencer plays a bass
// line and hats under the action; one-shots cover shooting, explosions, pickups, hits and
// fanfares. The context is created on the first user gesture, so nothing plays before the
// player opts in, and M toggles the mute.

export function createAudio() {
  let context = null;
  let master = null;
  let muted = false;
  let musicStep = 0;
  let musicTimer = 0;
  let musicOn = false;

  // A minor-key bass line that drives the game forward; 16 steps, one step every 0.14 s.
  const BASSLINE = [55, 0, 55, 0, 65.41, 0, 55, 0, 49, 0, 49, 0, 58.27, 0, 73.42, 0];

  function ensure() {
    if (context) return true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = 0.5;
      master.connect(context.destination);
      return true;
    } catch {
      return false;
    }
  }

  function tone(frequency, duration, type, volume, slideTo) {
    if (!context || muted) return;
    const now = context.currentTime;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function noise(duration, volume, filterFrequency) {
    if (!context || muted) return;
    const now = context.currentTime;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFrequency;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
  }

  return {
    /** Call from a user gesture so the browser allows audio. */
    unlock() {
      if (ensure() && context.state === 'suspended') context.resume().catch(() => {});
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() {
      return muted;
    },
    shoot() {
      tone(920, 0.09, 'square', 0.11, 320);
    },
    explosion(big) {
      noise(big ? 0.5 : 0.28, big ? 0.5 : 0.3, big ? 900 : 1400);
      tone(big ? 120 : 170, 0.3, 'sine', 0.35, 40);
    },
    pickup(combo) {
      const base = 660 * Math.pow(1.059463, Math.min(combo, 12));
      tone(base, 0.09, 'sine', 0.22);
      tone(base * 1.5, 0.12, 'sine', 0.16);
    },
    hit() {
      tone(220, 0.25, 'sawtooth', 0.3, 60);
      noise(0.25, 0.35, 700);
    },
    powerup() {
      tone(523, 0.1, 'triangle', 0.25);
      setTimeout(() => tone(784, 0.14, 'triangle', 0.25), 90);
      setTimeout(() => tone(1047, 0.2, 'triangle', 0.25), 180);
    },
    waveClear() {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.22), i * 110));
    },
    extraLife() {
      [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'sine', 0.22), i * 90));
    },
    gameOver() {
      [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.25), i * 220));
    },
    /** Advance the music sequencer; call every frame while playing. */
    update(dt, playing) {
      if (!context || muted || !playing) return;
      musicOn = true;
      musicTimer -= dt;
      while (musicTimer <= 0) {
        musicTimer += 0.14;
        const bass = BASSLINE[musicStep % 16];
        if (bass > 0) tone(bass, 0.13, 'sawtooth', 0.07);
        if (musicStep % 4 === 2) noise(0.03, 0.05, 6000);
        musicStep += 1;
      }
    },
    stopMusic() {
      musicOn = false;
    },
  };
}
