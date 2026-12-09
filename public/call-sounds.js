const cues = {
  join:[520,700,870],
  leave:[720,520,370],
  share:[440,660,920],
  mute:[450,310],
  unmute:[360,610]
};

export function createCallSounds() {
  let context;
  return {
    unlock() {
      try {
        context ??= new AudioContext();
        if (context.state === 'suspended') void context.resume().catch(() => {});
      } catch {}
    },
    play(cue) {
      if (!context || context.state !== 'running' || !Object.hasOwn(cues,cue)) return;
      cues[cue].forEach((frequency,index) => {
        const start = context.currentTime+index*.067;
        const voice = context.createOscillator();
        const volume = context.createGain();
        voice.type = 'sine';
        voice.frequency.setValueAtTime(frequency,start);
        volume.gain.setValueAtTime(.0001,start);
        volume.gain.exponentialRampToValueAtTime(.085,start+.018);
        volume.gain.exponentialRampToValueAtTime(.0001,start+.14);
        voice.connect(volume).connect(context.destination);
        voice.start(start);
        voice.stop(start+.15);
      });
    },
    close() { if (context) void context.close().catch(() => {}); }
  };
}
