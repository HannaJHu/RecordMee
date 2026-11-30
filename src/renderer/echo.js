// Echo filter for laptop speakers.
// Your mic hears the other person's voice (or a YouTube video) coming out of your speakers.
// The app also gets that same sound directly from the computer ("them"). So when "them" is playing,
// it learns how loud the echo usually is in your mic, and only counts your mic as YOU when it is
// clearly louder than that echo. Everything else is treated as echo: silence is sent and the meter stays flat.
(function (root) {
  class EchoGate {
    constructor({ holdMs = 700, floor = 0.008 } = {}) {
      this.holdMs = holdMs;   // echo can trail a little after their sound stops
      this.floor = floor;     // quieter than this is just room noise
      this.themAt = -1e9; this.themLevel = 0;
      this.echoGain = 0.5;    // learned: echo loudness in your mic / their loudness. Starts careful.
      this.enabled = true;
    }

    // Call for every chunk of "them" audio (rms is the loudness, 0 to 1).
    them(rms, now) {
      if (rms > 0.01) { this.themAt = now; this.themLevel = Math.max(rms, this.themLevel * 0.9); }
    }

    // Call for every chunk of mic audio. Returns { you: true/false, level } where level is what the meter shows.
    me(rms, now) {
      const themActive = now - this.themAt < this.holdMs;
      // Nothing playing (or filter off): always send the mic. Quiet sound only keeps the meter flat.
      if (!this.enabled || !themActive) return { you: true, level: rms < this.floor ? 0 : rms };
      if (rms < this.floor) return { you: false, level: 0 };
      const ratio = rms / Math.max(this.themLevel, 1e-4);
      // Your voice over their sound: much louder than the usual echo.
      const youTalking = ratio > Math.max(this.echoGain * 3, 0.35);
      // Learn the echo level only from chunks that look like echo, slowly.
      if (!youTalking) this.echoGain = Math.min(2, Math.max(0.02, this.echoGain * 0.95 + ratio * 0.05));
      return youTalking ? { you: true, level: rms } : { you: false, level: 0 };
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { EchoGate };
  else root.EchoGate = EchoGate;
})(typeof window !== 'undefined' ? window : globalThis);
