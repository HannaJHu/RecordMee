// One Deepgram streaming socket per speaker ("me" = mic, "them" = system audio).
// Two mono sockets cost the same as one 2-channel socket (Deepgram bills per channel).
const WebSocket = require('ws');

const PARAMS = new URLSearchParams({
  model: 'nova-3', language: 'en-US', encoding: 'linear16', sample_rate: '16000', channels: '1',
  punctuate: 'true', smart_format: 'true', filler_words: 'true',
  interim_results: 'true', endpointing: '400', utterance_end_ms: '1000', vad_events: 'true',
});

// Key terms Deepgram accepts: short words and phrases, plain characters, not too many.
function cleanKeyterms(list) {
  return [...new Set((list || [])
    .map((k) => String(k).replace(/[^\p{L}\p{N} .+#&/-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((k) => k.length >= 2 && k.length <= 40))].slice(0, 50);
}

class DeepgramStream {
  constructor({ apiKey, speaker, onSegment, onStatus, keyterms = [], url = process.env.DEEPGRAM_URL || 'wss://api.deepgram.com/v1/listen' }) {
    Object.assign(this, { apiKey, speaker, onSegment, onStatus, url });
    this.keyterms = cleanKeyterms(keyterms);
    this.queue = []; this.closed = false; this.seconds = 0; this.retries = 0;
    this.open();
  }

  query() {
    // Keyterm prompting (Nova-3): tells Deepgram to expect your project words, so it doesn't mishear them.
    const q = new URLSearchParams(PARAMS);
    for (const k of this.keyterms) q.append('keyterm', k);
    return q.toString();
  }

  open() {
    const ws = new WebSocket(`${this.url}?${this.query()}`, { headers: { Authorization: `Token ${this.apiKey}` } });
    this.ws = ws;
    // Deepgram turned the connection down before it opened. The status code says why.
    ws.on('unexpected-response', (_req, res) => {
      const code = res.statusCode;
      ws.terminate();
      if (this.closed) return;
      if (code === 401 || code === 403) { this.fatal = true; this.onStatus?.(this.speaker, 'error: Deepgram rejected the key. Check it in Settings.'); return; }
      if (code === 400 && this.keyterms.length) {
        // Usually a special word it couldn't use. Try again without the special words.
        this.keyterms = []; this.skipReconnect = true;
        this.onStatus?.(this.speaker, 'reconnecting without special words');
        setTimeout(() => { this.skipReconnect = false; if (!this.closed) this.open(); }, 300);
        return;
      }
      if (code === 402) { this.fatal = true; this.onStatus?.(this.speaker, 'error: Deepgram credit is used up. Switch to free speech-to-text in Settings.'); return; }
      this.onStatus?.(this.speaker, `error: Deepgram said no (${code}). Trying again...`);
    });
    ws.on('open', () => {
      this.retries = 0;
      if (this.closed) { for (const b of this.queue.splice(0)) ws.send(b); this.finish(ws); return; } // ended while connecting: send what we have, then finish
      this.onStatus?.(this.speaker, 'connected');
      for (const b of this.queue.splice(0)) ws.send(b);
      this.keepAlive = setInterval(() => this.safeSend(JSON.stringify({ type: 'KeepAlive' })), 8000);
    });
    ws.on('message', (raw) => this.handle(raw));
    ws.on('error', (e) => {
      if (this.closed || this.fatal || this.skipReconnect) return; // closing on purpose: not a problem
      if (/\b(401|403)\b/.test(e.message)) { this.fatal = true; this.onStatus?.(this.speaker, 'error: Deepgram rejected the key. Check it in Settings.'); return; }
      if (/Unexpected server response/i.test(e.message)) return; // already explained above
      this.onStatus?.(this.speaker, `error: ${e.message}`);
    });
    ws.on('close', (code) => {
      clearInterval(this.keepAlive);
      if (this.closed || this.fatal || this.skipReconnect || ws !== this.ws) return;
      if (++this.retries > 6) { this.fatal = true; this.onStatus?.(this.speaker, 'error: lost the connection to Deepgram. Check your internet, then start the call again.'); return; }
      this.onStatus?.(this.speaker, `reconnecting (${code})`);
      setTimeout(() => { if (!this.closed) this.open(); }, Math.min(8000, 1000 * this.retries));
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
    else if (this.queue.length < 300) this.queue.push(pcm); // up to 30 s while connecting
  }

  // Ends the stream politely: tells Deepgram to finish, then closes.
  finish(ws) {
    try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { /* ignore */ }
    setTimeout(() => { try { ws.close(); } catch { /* ignore */ } }, 500);
  }

  close() {
    this.closed = true; clearInterval(this.keepAlive);
    // Still connecting: don't cut it off mid-handshake (that caused the "closed before the
    // connection was established" message). It closes itself as soon as it opens.
    if (this.ws?.readyState === WebSocket.OPEN) this.finish(this.ws);
  }
}

module.exports = { DeepgramStream, costPerMinute: 0.0048, cleanKeyterms };
