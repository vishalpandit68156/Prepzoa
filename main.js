// Prepzoa - interview practice app (main process)
// Mock interviews with AI feedback, MCQ practice and history.
// The OpenAI API key is stored encrypted and never reaches the renderer.

const { app, BrowserWindow, ipcMain, safeStorage, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const OPENAI = 'https://api.openai.com/v1';
let win;
const activeStreams = new Map(); // requestId -> AbortController

// ---------------- Settings ----------------
const userDir = () => app.getPath('userData');
const settingsFile = () => path.join(userDir(), 'settings.json');
const sessionsDir = () => path.join(userDir(), 'sessions');

const DEFAULTS = {
  apiKeyEnc: '',
  transcribeModel: 'gpt-4o-mini-transcribe',
  chatModel: 'gpt-4.1-mini',      // questions + MCQs
  coachModel: 'gpt-4.1',          // answer review + session feedback
  language: 'en',                 // en | hi | auto  (for your spoken answers)
    resume: '',
  jobDescription: '',
  role: 'Fresher software developer'
};

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
function getApiKey() {
  const s = loadSettings();
  if (!s.apiKeyEnc) return '';
  try {
    const buf = Buffer.from(s.apiKeyEnc, 'base64');
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch { return ''; }
}
function publicSettings() {
  const { apiKeyEnc, ...rest } = loadSettings();
  return { ...rest, hasApiKey: !!apiKeyEnc };
}

// ---------------- Window ----------------
function createWindow() {
  win = new BrowserWindow({
    width: 560,
    height: 760,
    minWidth: 420,
    minHeight: 520,
    frame: false,
    backgroundColor: '#11131a',
    title: 'Prepzoa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Only the microphone is ever requested (to record your own practice answers).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    const audioOnly = permission === 'media' && (!details.mediaTypes || details.mediaTypes.every((t) => t === 'audio'));
    cb(audioOnly || permission === 'clipboard-sanitized-write');
  });

  // Open external links in the browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// ---------------- OpenAI helpers ----------------
function requireKey() {
  const key = getApiKey();
  if (!key) throw new Error('OpenAI API key missing. Add it in Settings.');
  return key;
}

async function transcribe(audioBuffer, mime) {
  const key = requireKey();
  const s = loadSettings();
  const ext = mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: mime }), `answer.${ext}`);
  form.append('model', s.transcribeModel);
  if (s.language && s.language !== 'auto') form.append('language', s.language);
  form.append('prompt', 'A candidate answering a practice interview question. May contain English, Hindi or Hinglish and technical terms.');
  const res = await fetch(`${OPENAI}/audio/transcriptions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form
  });
  if (!res.ok) throw new Error(`Transcription failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()).text || '').trim();
}

async function jsonChat(model, system, user, temperature = 0.2) {
  const key = requireKey();
  const res = await fetch(`${OPENAI}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
    }),
    signal: AbortSignal.timeout(60000)
  });
  if (!res.ok) throw new Error(`(${res.status}) ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return JSON.parse(json.choices[0].message.content);
}

// Streams chat completion deltas to the renderer.
async function streamChat({ requestId, model, messages, maxTokens = 800 }) {
  const controller = new AbortController();
  activeStreams.set(requestId, controller);
  let full = '';
  let timedOut = '';
  const firstTimer = setTimeout(() => { timedOut = 'No reply from OpenAI in 45 seconds. Check your internet connection or API key.'; controller.abort(); }, 45000);
  const totalTimer = setTimeout(() => { timedOut = 'The reply took more than 2 minutes and was stopped.'; controller.abort(); }, 120000);
  try {
    const key = requireKey();
    const res = await fetch(`${OPENAI}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: maxTokens, temperature: 0.4 }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`Request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const data = t.slice(5).trim();
        if (data === '[DONE]') continue;
        let parsed;
        try { parsed = JSON.parse(data); } catch { continue; }
        if (parsed.error) throw new Error(parsed.error.message || 'OpenAI error');
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          if (!full) clearTimeout(firstTimer);
          full += delta;
          win?.webContents.send('ai:delta', { requestId, delta });
        }
      }
    }
    win?.webContents.send('ai:done', { requestId, text: full });
  } catch (e) {
    if (timedOut) win?.webContents.send('ai:error', { requestId, error: timedOut });
    else if (e.name === 'AbortError') win?.webContents.send('ai:done', { requestId, text: full, aborted: true });
    else win?.webContents.send('ai:error', { requestId, error: e.message });
  } finally {
    clearTimeout(firstTimer); clearTimeout(totalTimer);
    activeStreams.delete(requestId);
  }
}

const langLine = () => 'Always write in simple, clear English, even if the candidate answered in Hindi.';

function contextBlock(s) {
  return [
    `Target role: ${s.role || 'Fresher software developer'}`,
    s.resume ? `Candidate resume:\n${s.resume}` : '',
    s.jobDescription ? `Job description:\n${s.jobDescription}` : ''
  ].filter(Boolean).join('\n\n');
}

// ---------------- IPC: settings ----------------
ipcMain.handle('settings:get', () => publicSettings());

ipcMain.handle('settings:set', (_e, patch) => {
  const next = { ...loadSettings(), ...patch };
  delete next.hasApiKey;
  if (typeof patch.apiKey === 'string') {
    const k = patch.apiKey.trim();
    next.apiKeyEnc = k
      ? (safeStorage.isEncryptionAvailable()
          ? safeStorage.encryptString(k).toString('base64')
          : Buffer.from(k, 'utf8').toString('base64'))
      : '';
    delete next.apiKey;
  }
  saveSettings(next);
  return publicSettings();
});

ipcMain.handle('settings:clearKey', () => {
  const s = loadSettings();
  s.apiKeyEnc = '';
  saveSettings(s);
  return publicSettings();
});

// ---------------- IPC: mock interview ----------------
ipcMain.handle('ai:transcribe', async (_e, { audio, mime }) => {
  try { return { text: await transcribe(Buffer.from(audio), mime) }; }
  catch (e) { return { error: e.message }; }
});

ipcMain.handle('interview:questions', async (_e, { count, focus, difficulty }) => {
  const s = loadSettings();
  try {
    const out = await jsonChat(
      s.chatModel,
      'You are a friendly but realistic interviewer running a PRACTICE mock interview. Return JSON {"questions":[{"q":string,"type":"intro|technical|project|behavioural|hr"}]}. Each question is spoken aloud, under 30 words, and tailored to the resume, job description and focus if given. Mix types unless a focus is given.',
      `${contextBlock(s)}\n\nFocus: ${focus}\nDifficulty: ${difficulty}\nNumber of questions: ${count}`,
      0.8
    );
    const qs = (out.questions || []).filter((q) => q && q.q).slice(0, count);
    if (!qs.length) throw new Error('No questions returned');
    return { questions: qs };
  } catch (e) { return { error: e.message }; }
});

// Reviews the candidate's OWN answer after they give it.
ipcMain.handle('interview:review', (_e, { requestId, question, answer }) => {
  const s = loadSettings();
  const messages = [
    { role: 'system', content: [
      'You are an interview coach reviewing a candidate\'s practice answer. Be honest, specific and encouraging.',
      langLine(s),
      'Format (markdown):',
      '**Score: X/10**',
      '### What worked\n2 short bullets',
      '### Improve\n2-3 short bullets (content, structure, clarity, confidence, filler words)',
      '### Stronger version\nRewrite THEIR answer in first person, keeping their own facts and experience, 3-5 spoken sentences. Do not invent companies, degrees or numbers.',
      'If the answer is empty or off-topic, say so kindly and give a short outline of how to approach the question instead.',
      '\n' + contextBlock(s)
    ].join('\n') },
    { role: 'user', content: `Question: ${question}\n\nCandidate's answer: ${answer || '(no answer)'}` }
  ];
  streamChat({ requestId, model: s.coachModel, messages, maxTokens: 700 });
  return { ok: true };
});

ipcMain.handle('interview:hint', (_e, { requestId, question }) => {
  const s = loadSettings();
  const messages = [
    { role: 'system', content: `You are an interview coach. Give the candidate a short HINT for how to structure their own answer (for example STAR for behavioural questions): 3 short bullets of what to cover. Do not write the answer for them. ${langLine(s)}\n\n${contextBlock(s)}` },
    { role: 'user', content: question }
  ];
  streamChat({ requestId, model: s.chatModel, messages, maxTokens: 220 });
  return { ok: true };
});

ipcMain.handle('ai:feedback', (_e, { requestId, transcript }) => {
  const s = loadSettings();
  const messages = [
    { role: 'system', content: `You are an experienced interview coach for Indian tech candidates. Given a practice mock-interview transcript (questions, the candidate's own answers and per-answer scores), give concise overall feedback: overall impression (2 lines), average score, 3 strengths, 3 things to improve with a better sample line for each, and 3 topics to revise next. Use short markdown headings and bullets. ${langLine(s)}\n\n${contextBlock(s)}` },
    { role: 'user', content: transcript }
  ];
  streamChat({ requestId, model: s.coachModel, messages, maxTokens: 900 });
  return { ok: true };
});

ipcMain.handle('ai:cancel', (_e, requestId) => {
  activeStreams.get(requestId)?.abort();
  return true;
});

// ---------------- IPC: MCQ practice ----------------
ipcMain.handle('mcq:generate', async (_e, { topic, count, difficulty }) => {
  const s = loadSettings();
  try {
    const out = await jsonChat(
      s.chatModel,
      'You write multiple-choice questions for Indian campus placement and college viva practice. Return JSON {"questions":[{"q":string,"options":[4 strings],"answer":index 0-3,"explanation":string under 30 words}]}. Exactly one correct option. Vary which index is correct. No "all of the above".',
      `Topic: ${topic}\nDifficulty: ${difficulty}\nNumber of questions: ${count}`,
      0.8
    );
    const qs = (out.questions || []).filter((q) => q.q && Array.isArray(q.options) && q.options.length === 4 && Number.isInteger(q.answer));
    if (!qs.length) throw new Error('Model returned no valid questions');
    return { questions: qs.slice(0, count) };
  } catch (e) { return { error: e.message }; }
});

// ---------------- IPC: history ----------------
ipcMain.handle('sessions:save', (_e, data) => {
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(path.join(sessionsDir(), `${path.basename(String(data.id))}.json`), JSON.stringify(data, null, 2));
  return true;
});
ipcMain.handle('sessions:list', () => {
  try {
    return fs.readdirSync(sessionsDir())
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(sessionsDir(), f), 'utf8')))
      .sort((a, b) => b.startedAt - a.startedAt)
      .map(({ id, title, startedAt, items }) => ({ id, title, startedAt, count: items.length }));
  } catch { return []; }
});
ipcMain.handle('sessions:get', (_e, id) => {
  try { return JSON.parse(fs.readFileSync(path.join(sessionsDir(), `${path.basename(id)}.json`), 'utf8')); }
  catch { return null; }
});
ipcMain.handle('sessions:delete', (_e, id) => {
  try { fs.unlinkSync(path.join(sessionsDir(), `${path.basename(id)}.json`)); } catch {}
  return true;
});

// ---------------- Window controls ----------------
ipcMain.handle('win:minimize', () => win.minimize());
ipcMain.handle('win:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.handle('win:close', () => app.quit());

// ---------------- App lifecycle ----------------
app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
