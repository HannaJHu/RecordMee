// Codex with your ChatGPT plan. Instead of an API key that bills per request, this runs OpenAI's
// "codex" program that is installed on this laptop and signed in with your ChatGPT account, so the
// work uses your plan's Codex usage. It is slow to start (several seconds), so the app only uses it
// for interview prep, never for live answers.
//
// One-time setup on the laptop (PowerShell):  npm install -g @openai/codex   then   codex login
// This is the same thing the @openai/codex-sdk package does: run "codex exec" and read its JSON lines.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TRIPLES = {
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  darwin: { x64: 'x86_64-apple-darwin', arm64: 'aarch64-apple-darwin' },
  linux: { x64: 'x86_64-unknown-linux-musl', arm64: 'aarch64-unknown-linux-musl' },
};
const PLATFORM_PKG = { win32: 'win32', darwin: 'darwin', linux: 'linux' };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// The real program inside an npm install of @openai/codex (pkgRoot = .../node_modules/@openai/codex).
function nativeFrom(pkgRoot, platform = process.platform, arch = process.arch) {
  const triple = TRIPLES[platform]?.[arch]; if (!triple) return null;
  const exe = platform === 'win32' ? 'codex.exe' : 'codex';
  const plat = `codex-${PLATFORM_PKG[platform]}-${arch}`;
  const vendors = [
    path.join(pkgRoot, 'node_modules', '@openai', plat, 'vendor'), // usual npm layout
    path.join(pkgRoot, '..', plat, 'vendor'),                       // hoisted
    path.join(pkgRoot, 'vendor'),                                   // older single package
  ];
  for (const v of vendors) {
    const root = path.join(v, triple);
    for (const [bin, extra] of [[path.join(root, 'bin', exe), 'codex-path'], [path.join(root, 'codex', exe), 'path']]) {
      if (isFile(bin)) return { exe: bin, pathDirs: [path.join(root, extra)].filter(isDir) };
    }
  }
  return null;
}

// Finds codex on this laptop. Returns { exe, pathDirs } or null.
function find({ override, env = process.env, platform = process.platform } = {}) {
  if (override && isFile(override)) return { exe: override, pathDirs: [] };
  if (env.CODEX_PATH && isFile(env.CODEX_PATH)) return { exe: env.CODEX_PATH, pathDirs: [] };
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = (env.PATH || env.Path || '').split(sep).filter(Boolean);
  if (platform === 'win32' && env.APPDATA) dirs.push(path.join(env.APPDATA, 'npm')); // npm's global folder
  for (const dir of dirs) {
    // npm puts a small launcher here and the package in node_modules next to it.
    const pkg = path.join(dir, 'node_modules', '@openai', 'codex');
    if (isDir(pkg)) { const n = nativeFrom(pkg, platform); if (n) return n; }
    if (platform === 'win32') {
      if (isFile(path.join(dir, 'codex.exe'))) return { exe: path.join(dir, 'codex.exe'), pathDirs: [] };
    } else {
      const p = path.join(dir, 'codex');
      if (!isFile(p)) continue;
      let real = p; try { real = fs.realpathSync(p); } catch {}
      // A Node launcher (bin/codex.js) points at the package; otherwise it is the program itself.
      let head = ''; try { head = fs.readFileSync(real, { encoding: 'latin1' }).slice(0, 40); } catch {}
      if (/node/.test(head)) { const n = nativeFrom(path.dirname(path.dirname(real)), platform); if (n) return n; }
      else return { exe: real, pathDirs: [] };
    }
  }
  return null;
}

function envFor(found) {
  const env = { ...process.env };
  if (found.pathDirs.length) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    env[key] = [...found.pathDirs, env[key] || ''].join(path.delimiter);
  }
  return env;
}

// Plain words for what went wrong.
function friendly(msg) {
  const m = String(msg || '');
  if (/not logged in|401 unauthori[sz]ed|please (log|sign) ?in|run `?codex login/i.test(m)) return 'Codex is not signed in. In Settings, click "Sign in with ChatGPT".';
  if (/usage limit|rate limit|429|quota|limit reached/i.test(m)) return 'Your ChatGPT plan has used its Codex limit for now. The app will use your other AIs.';
  if (/ENOENT|spawn .* not found|is not recognized/i.test(m)) return 'Codex is not installed on this laptop. See the steps in Settings.';
  return `Codex error: ${m.slice(0, 200)}`;
}

// After Codex fails (not signed in, plan limit, too slow), skip it for a while so prep doesn't wait on it.
let pausedUntil = 0; let pauseWhy = '';
const pause = (ms, why) => { pausedUntil = Date.now() + ms; pauseWhy = why; };
const resume = () => { pausedUntil = 0; pauseWhy = ''; };
const paused = () => (Date.now() < pausedUntil ? pauseWhy : '');

// Runs one prompt. Resolves with { text }. Codex replies all at once at the end, not word by word.
function run({ found, system, user, signal, images = [], timeoutMs = 120000 }) {
  if (paused()) return Promise.reject(new Error(paused()));
  return new Promise((resolve, reject0) => {
    const reject = (e) => {
      const m = e.message;
      if (/not signed in|not installed/.test(m)) pause(30 * 60000, m);
      else if (/limit/.test(m)) pause(60 * 60000, m);
      else if (/no answer after/.test(m)) pause(10 * 60000, 'Codex was too slow a moment ago, so the app is using your other AIs for now.');
      reject0(e);
    };
    const dir = path.join(os.tmpdir(), 'recordmee-codex'); // an empty folder: nothing for it to read or change
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const args = ['exec', '--experimental-json', '--skip-git-repo-check', '--sandbox', 'read-only',
      '-c', 'approval_policy=never', '-c', 'model_reasoning_effort=low', '-c', 'web_search=disabled',
      ...images.flatMap((f) => ['--image', f]), '-'];
    let child;
    // found.pre: extra leading arguments (only the tests use it, to run a stand-in script through Node)
    try { child = spawn(found.exe, [...(found.pre || []), ...args], { cwd: dir, env: envFor(found), windowsHide: true }); }
    catch (e) { reject(new Error(friendly(e.message))); return; }
    let text = ''; let failed = ''; let lastErr = ''; let stderr = ''; let buf = ''; let done = false;
    const finish = (err) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); err ? reject(err) : resolve({ text, usd: 0 }); };
    const onAbort = () => { try { child.kill(); } catch {} finish(new Error('Stopped.')); };
    const timer = setTimeout(() => { try { child.kill(); } catch {} finish(new Error(`Codex error 503: no answer after ${Math.round(timeoutMs / 1000)} seconds (busy)`)); }, timeoutMs);
    if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener('abort', onAbort, { once: true }); }
    const line = (l) => {
      let ev; try { ev = JSON.parse(l); } catch { return; }
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') text = ev.item.text || text;
      else if (ev.type === 'turn.failed') failed = ev.error?.message || 'the request failed';
      else if (ev.type === 'error') lastErr = ev.message || lastErr; // "Reconnecting..." messages are not fatal
    };
    child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    child.on('error', (e) => finish(new Error(friendly(e.message))));
    child.on('close', () => {
      if (buf.trim()) line(buf.trim());
      if (text.trim() && !failed) finish();
      else finish(new Error(friendly(failed || lastErr || stderr.trim() || 'returned an empty answer')));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(`${system}\n\n${user}\n\nWrite your answer directly in your reply. Do not run commands, read files or edit files.`);
  });
}

// Is codex installed and signed in? Resolves { found, signedIn, msg }.
function status(found) {
  return new Promise((resolve) => {
    if (!found) { resolve({ found: false, signedIn: false, msg: 'Codex is not installed on this laptop.' }); return; }
    execFile(found.exe, ['login', 'status'], { env: envFor(found), windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => {
      const out = `${stdout || ''}${stderr || ''}`.replace(/^WARNING:.*$/gm, '').trim();
      const signedIn = !err && !/not logged in/i.test(out);
      if (signedIn) resume(); else if (/not logged in/i.test(out)) pause(30 * 60000, friendly('not logged in'));
      resolve({ found: true, signedIn, msg: signedIn ? (out.split('\n').pop() || 'Signed in.') : 'Installed, but not signed in yet.' });
    });
  });
}

// Opens the ChatGPT sign-in page in your browser and waits until you finish (up to 5 minutes).
function login(found) {
  return new Promise((resolve) => {
    if (!found) { resolve({ ok: false, msg: 'Codex is not installed on this laptop.' }); return; }
    const child = spawn(found.exe, ['login'], { env: envFor(found), windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, 300000);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, msg: friendly(e.message) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, msg: code === 0 ? 'Signed in.' : 'Sign-in did not finish. Try again.', detail: out.slice(-500) }); });
  });
}

module.exports = { find, nativeFrom, run, status, login, friendly, resume, paused };
