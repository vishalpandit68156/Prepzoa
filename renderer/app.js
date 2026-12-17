// Prepzoa - shared renderer helpers: tabs, streaming, history, settings
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let settings = {};
const streams = new Map(); // requestId -> { el, text, onDone, onError }

// ---------------- UI helpers ----------------
function setStatus(kind, text) {
  $('#status').className = 'status ' + (kind || '');
  $('#statusText').textContent = text;
}
function banner(msg, isErr) {
  const b = $('#banner');
  if (!msg) { b.hidden = true; return; }
  b.textContent = msg;
  b.className = 'banner' + (isErr ? ' err' : '');
  b.hidden = false;
  clearTimeout(banner.t);
  banner.t = setTimeout(() => (b.hidden = true), isErr ? 9000 : 5000);
}
function showView(name) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + name));
  if (name === 'history') loadHistory();
}
function needKey(what) {
  if (settings.hasApiKey) return false;
  banner(`Add your OpenAI API key in Settings to use ${what || 'this feature'}.`, true);
  showView('settings');
  return true;
}
function makeCard(feed, { q, a = '', you = '', tag = 'Q' }) {
  const card = document.createElement('div');
  card.className = 'qa';
  card.innerHTML = `
    <div class="q"><span class="tag"></span><span class="qt"></span></div>
    <div class="you" hidden></div>
    <div class="a"></div>`;
  card.querySelector('.tag').textContent = tag;
  card.querySelector('.qt').textContent = q;
  card.querySelector('.a').innerHTML = renderMarkdown(a);
  if (you) { const y = card.querySelector('.you'); y.hidden = false; y.textContent = 'You: ' + you; }
  feed.appendChild(card);
  feed.scrollTop = feed.scrollHeight;
  return card;
}

// Start a streamed AI reply into an element. `start(requestId)` calls the API.
function streamInto(el, start, onDone) {
  const requestId = uid();
  el.innerHTML = '';
  el.classList.add('thinking');
  streams.set(requestId, {
    el, text: '',
    onDone: (text) => { el.classList.remove('thinking'); onDone && onDone(text); },
    onError: () => { el.classList.remove('thinking'); onDone && onDone(null); }
  });
  setStatus('thinking', 'Thinking…');
  start(requestId);
  return requestId;
}

window.api.onDelta(({ requestId, delta }) => {
  const s = streams.get(requestId);
  if (!s) return;
  s.text += delta;
  s.el.innerHTML = renderMarkdown(s.text);
  const feed = s.el.closest('.feed, .iv');
  if (feed) feed.scrollTop = feed.scrollHeight;
});
window.api.onDone(({ requestId, text, aborted }) => {
  const s = streams.get(requestId);
  if (!s) return;
  streams.delete(requestId);
  if (aborted && !text) { s.el.textContent = '(stopped)'; s.el.classList.add('stopped'); }
  s.onDone(text);
  setStatus('', 'Ready');
});
window.api.onError(({ requestId, error }) => {
  const s = streams.get(requestId);
  if (s) { s.el.textContent = '⚠ ' + error; streams.delete(requestId); s.onError(); }
  banner(error, true);
  setStatus('error', 'Error');
});

function stopAll() {
  for (const id of streams.keys()) window.api.cancel(id);
  speechSynthesis.cancel();
}
setInterval(() => { $('#btnStop').hidden = streams.size === 0; }, 250);

// ---------------- History ----------------
let openSession = null;
async function loadHistory() {
  $('#historyDetail').hidden = true;
  const list = $('#historyList');
  list.hidden = false;
  const sessions = await window.api.listSessions();
  list.innerHTML = sessions.length ? '' : '<div class="empty">No sessions yet. Finish a mock interview or MCQ quiz and it will show up here.</div>';
  sessions.forEach((s) => {
    const el = document.createElement('div');
    el.className = 'item';
    el.innerHTML = '<div class="t"></div><div class="m"></div>';
    el.querySelector('.t').textContent = s.title || 'Session';
    el.querySelector('.m').textContent = `${new Date(s.startedAt).toLocaleString()} · ${s.count} items`;
    el.onclick = () => openHistory(s.id);
    list.appendChild(el);
  });
}
async function openHistory(id) {
  openSession = await window.api.getSession(id);
  if (!openSession) return;
  $('#historyList').hidden = true;
  $('#historyDetail').hidden = false;
  $('#btnFeedback').hidden = !openSession.items.some((i) => i.kind === 'interview');
  const feed = $('#historyFeed');
  feed.innerHTML = '';
  openSession.items.forEach((i) => makeCard(feed, { q: i.q, a: i.a, you: i.you, tag: i.kind === 'mcq' ? '✓' : 'Q' }));
  if (openSession.overall) makeCard(feed, { q: 'Overall feedback', a: openSession.overall, tag: '★' });
  feed.scrollTop = 0;
}
function sessionTranscript(s) {
  return s.items.map((i, n) =>
    `Q${n + 1}: ${i.q}\nCandidate's answer: ${i.you || '(skipped)'}${i.score != null ? `\nScore: ${i.score}/10` : ''}`
  ).join('\n\n');
}
function overallFeedback(sess, feed, done) {
  if (needKey('Feedback')) return;
  const card = makeCard(feed, { q: 'Overall feedback', tag: '★' });
  streamInto(card.querySelector('.a'), (id) => window.api.feedback(id, sessionTranscript(sess)), async (text) => {
    if (text) { sess.overall = text; await window.api.saveSession(sess); }
    done && done();
  });
}

// ---------------- Settings ----------------
function fillSettings() {
  const f = $('#settingsForm');
  for (const el of f.elements) {
    if (!el.name || el.name === 'apiKey') continue;
    if (settings[el.name] !== undefined) el.value = settings[el.name];
  }
  $('#keyState').textContent = settings.hasApiKey ? '✓ saved' : '(not set)';
}
async function saveSettingsForm(e) {
  e && e.preventDefault();
  const patch = {};
  for (const el of $('#settingsForm').elements) {
    if (!el.name) continue;
    if (el.name === 'apiKey') { if (el.value.trim()) patch.apiKey = el.value.trim(); continue; }
    patch[el.name] = el.value;
  }
  settings = await window.api.setSettings(patch);
  $('#settingsForm').elements.apiKey.value = '';
  fillSettings();
  $('#savedMsg').textContent = 'Saved ✓';
  setTimeout(() => ($('#savedMsg').textContent = ''), 2000);
}

// ---------------- Wiring ----------------
$$('.tab').forEach((t) => (t.onclick = () => showView(t.dataset.view)));
$('#btnMin').onclick = () => window.api.minimize();
$('#btnMax').onclick = () => window.api.maximize();
$('#btnClose').onclick = () => window.api.close();
$('#btnStop').onclick = stopAll;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') stopAll(); });

$('#btnBack').onclick = loadHistory;
$('#btnDelete').onclick = async () => {
  if (!openSession || !confirm('Delete this session?')) return;
  await window.api.deleteSession(openSession.id);
  loadHistory();
};
$('#btnFeedback').onclick = () => openSession && overallFeedback(openSession, $('#historyFeed'));

$('#settingsForm').onsubmit = saveSettingsForm;
$('#btnClearKey').onclick = async () => {
  if (!confirm('Remove the saved API key?')) return;
  settings = await window.api.clearKey();
  fillSettings();
};
$('#btnResumeFile').onclick = () => $('#resumeFile').click();
$('#resumeFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (file) $('#settingsForm').elements.resume.value = await file.text();
};

(async () => {
  settings = await window.api.getSettings();
  fillSettings();
  if (!settings.hasApiKey) {
    showView('settings');
    banner('To get started, paste your OpenAI API key and click Save. (The built-in MCQ bank works without a key.)');
  }
})();
