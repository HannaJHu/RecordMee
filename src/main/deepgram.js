// One Deepgram streaming socket per speaker ("me" = mic, "them" = system audio).
// Two mono sockets cost the same as one 2-channel socket (Deepgram bills per channel).
const WebSocket = require('ws');

const PARAMS = new URLSearchParams({
  model: 'nova-3', language: 'en-US', encoding: 'linear16', sample_rate: '16000', channels: '1',
  punctuate: 'true', smart_format: 'true', filler_words: 'true',
  interim_results: 'true', endpointing: '400', utterance_end_ms: '1000', vad_events: 'true',
});

class DeepgramStream {
  constructor({ apiKey, speaker, onSegment, onStatus, keyterms = [] }) {
    Object.assign(this, { apiKey, speaker, onSegment, onStatus });
    // Keyterm prompting (Nova-3): tells Deepgram to expect your project words, so it doesn't mishear them.
    const q = new URLSearchParams(PARAMS);
    for (const k of keyterms) q.append('keyterm', k);
    this.query = q.toString();
    this.queue = []; this.closed = false; this.seconds = 0;
    this.open();
  }

  open() {
    this.ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${this.query}`, { headers: { Authorization: `Token ${this.apiKey}` } });
    this.ws.on('open', () => {
      this.onStatus?.(this.speaker, 'connected');
      for (const b of this.queue.splice(0)) this.ws.send(b);
      this.keepAlive = setInterval(() => this.safeSend(JSON.stringify({ type: 'KeepAlive' })), 8000);
    });
    this.ws.on('message', (raw) => this.handle(raw));
    this.ws.on('error', (e) => {
      // A rejected key will never work, so stop trying instead of reconnecting every second.
      if (/\b(401|403)\b/.test(e.message)) { this.fatal = true; this.onStatus?.(this.speaker, 'error: Deepgram rejected the key. Check it in Settings.'); return; }
      this.onStatus?.(this.speaker, `error: ${e.message}`);
    });
    this.ws.on('close', (code) => {
      clearInterval(this.keepAlive);
      if (!this.closed && !this.fatal) { this.onStatus?.(this.speaker, `reconnecting (${code})`); setTimeout(() => !this.closed && this.open(), 1000); }
    });
  }

  handle(raw) {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === 'Results') {
      const text = msg.channel?.alternatives?.[0]?.transcript || '';
      this.onSegment({ speaker: this.speaker, text, isFinal: !!msg.is_final, endOfTurn: !!msg.speech_final, interim: !msg.is_final });
    } else if (msg.type === 'UtteranceEnd') {
      this.onSegment({ speaker: this.speaker, text: '', isFinal: false, endOfTurn: true });
    } else if (msg.type === 'SpeechStarted') {
      this.onSegment({ speaker: this.speaker, text: '', speechStarted: true });
    }
  }

  safeSend(data) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(data); }

  // pcm: Buffer of 16-bit little-endian samples at 16 kHz
  write(pcm) {
    this.seconds += pcm.length / 32000;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(pcm);
    else if (this.queue.length < 50) this.queue.push(pcm);
  }

  close() {
    this.closed = true; clearInterval(this.keepAlive);
    this.safeSend(JSON.stringify({ type: 'CloseStream' }));
    setTimeout(() => this.ws?.close(), 500);
  }
}

module.exports = { DeepgramStream, costPerMinute: 0.0048 };
