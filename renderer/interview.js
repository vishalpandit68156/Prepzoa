// Prepzoa - mock interview: AI asks, YOU answer (voice or text), AI coach reviews.
(function () {
  const el = (id) => document.getElementById(id);
  const FALLBACK = [
    { q: 'Tell me about yourself.', type: 'intro' },
    { q: 'What is the difference between a process and a thread?', type: 'technical' },
    { q: 'Explain how a REST API works with a simple example.', type: 'technical' },
    { q: 'Tell me about a project you are proud of and what your role was.', type: 'project' },
    { q: 'Describe a time you missed a deadline. What did you learn from it?', type: 'behavioural' },
    { q: 'Why do you want to join our company?', type: 'hr' },
    { q: 'What are your strengths and one weakness you are working on?', type: 'hr' },
    { q: 'How would you find a duplicate number in an array?', type: 'technical' }
  ];

  let iv = null;          // { id, questions, idx, items[], startedAt }
  let timerInt = null;
  let rec = null;         // { recorder, stream, chunks, ctx, raf }
  let reviewing = false;

  const show = (which) => {
    el('ivSetup').hidden = which !== 'setup';
    el('ivRun').hidden = which !== 'run';
    el('ivResult').hidden = which !== 'result';
  };
  const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

  // ---------- voice ----------
  function speak(text) {
    if (el('ivVoice').value !== 'on' || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => /en-IN/i.test(x.lang)) || voices.find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }

  async function startRec() {
    if (needKey('voice answers')) return;
    speechSynthesis.cancel();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      // level meter
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const data = new Uint8Array(an.fftSize);
      const t0 = Date.now();
      const loop = () => {
        an.getByteTimeDomainData(data);
        let sum = 0; for (const x of data) { const d = (x - 128) / 128; sum += d * d; }
        el('meterMic').style.width = Math.min(100, Math.sqrt(sum / data.length) * 400) + '%';
        el('recState').textContent = '● Recording ' + fmt(Date.now() - t0);
        rec && (rec.raf = requestAnimationFrame(loop));
      };
      rec = { recorder, stream, chunks, ctx, mime: recorder.mimeType || 'audio/webm' };
      recorder.start(250);
      loop();
      el('ivRec').textContent = '■ Stop recording';
      el('ivRec').classList.add('on');
      setStatus('listening', 'Recording');
    } catch (e) {
      banner('Could not start the microphone: ' + e.message + '. Allow microphone access for Prepzoa in system settings.', true);
    }
  }

  async function stopRec() {
    if (!rec) return;
    const r = rec; rec = null;
    cancelAnimationFrame(r.raf);
    await new Promise((res) => { r.recorder.onstop = res; r.recorder.stop(); });
    r.stream.getTracks().forEach((t) => t.stop());
    r.ctx.close();
    el('meterMic').style.width = '0%';
    el('ivRec').textContent = '🎙 Record';
    el('ivRec').classList.remove('on');
    el('ivRec').disabled = true;
    el('recState').textContent = 'Transcribing…';
    setStatus('thinking', 'Transcribing');
    const blob = new Blob(r.chunks, { type: r.mime });
    const out = await window.api.transcribe(await blob.arrayBuffer(), r.mime);
    el('ivRec').disabled = false;
    setStatus('', 'Ready');
    if (out.error) { banner(out.error, true); el('recState').textContent = ''; return; }
    const box = el('ivAnswer');
    box.value = (box.value.trim() + ' ' + (out.text || '')).trim();
    el('recState').textContent = out.text ? 'Check or edit the text, then Submit.' : 'Nothing was heard. Please try again.';
  }

  // ---------- flow ----------
  async function start() {
    const focusSel = el('ivFocus').value;
    const focus = focusSel === 'custom' ? (el('ivCustom').value.trim() || 'General') : focusSel;
    const count = Number(el('ivCount').value);
    let questions;
    if (settings.hasApiKey) {
      el('ivStart').disabled = true; el('ivStart').textContent = 'Generating questions…';
      const res = await window.api.questions(count, focus, el('ivDiff').value);
      el('ivStart').disabled = false; el('ivStart').textContent = 'Start interview';
      if (res.error) banner('Could not generate questions, using the default list. (' + res.error + ')', true);
      questions = res.questions;
    } else {
      banner('No API key: using default questions. A key is needed for reviews.');
    }
    if (!questions || !questions.length) questions = FALLBACK.slice(0, count);
    iv = { id: 'iv-' + uid(), title: `Mock interview · ${focus}`, questions, idx: 0, items: [], startedAt: Date.now() };
    show('run');
    clearInterval(timerInt);
    timerInt = setInterval(() => iv && (el('ivTimer').textContent = fmt(Date.now() - iv.startedAt)), 500);
    render();
  }

  function avgScore() {
    const s = iv.items.map((i) => i.score).filter((x) => x != null);
    return s.length ? (s.reduce((a, b) => a + b, 0) / s.length).toFixed(1) : null;
  }

  function render() {
    const q = iv.questions[iv.idx];
    const n = iv.questions.length;
    el('ivProgress').textContent = `Q ${iv.idx + 1}/${n}`;
    el('ivBar').style.width = `${(iv.idx / n) * 100}%`;
    el('ivAvg').textContent = 'Avg ' + (avgScore() ?? '–');
    el('ivType').textContent = q.type || 'question';
    el('ivQ').textContent = q.q;
    el('ivAnswer').value = '';
    el('ivAnswer').disabled = false;
    el('ivHintOut').hidden = true;
    el('ivReview').hidden = true;
    el('ivSubmit').disabled = false;
    el('ivSkip').disabled = false;
    el('ivRec').disabled = false;
    el('ivNext').disabled = true;
    el('ivNext').textContent = iv.idx === n - 1 ? 'Finish ✓' : 'Next question →';
    el('recState').textContent = '';
    speak(q.q);
  }

  function parseScore(text) {
    const m = /score\s*[:\-]?\s*\**\s*(\d+(?:\.\d+)?)\s*\/\s*10/i.exec(text || '');
    return m ? Math.min(10, Number(m[1])) : null;
  }

  async function submit(skipped) {
    if (reviewing) return;
    if (rec) await stopRec();
    const q = iv.questions[iv.idx];
    const answer = skipped ? '' : el('ivAnswer').value.trim();
    if (!skipped && !answer) { banner('Speak or type your answer first (or click Skip).', true); return; }
    const item = { id: uid(), kind: 'interview', q: q.q, you: answer || '(skipped)', a: '', score: null, ts: Date.now() };
    iv.items.push(item);
    el('ivAnswer').disabled = true;
    el('ivSubmit').disabled = true; el('ivSkip').disabled = true; el('ivRec').disabled = true;

    if (skipped || !settings.hasApiKey) {
      if (!skipped) banner('Add your API key in Settings to get a review.', true);
      el('ivNext').disabled = false;
      persist();
      return;
    }
    reviewing = true;
    el('ivReview').hidden = false;
    streamInto(el('ivReviewText'), (id) => window.api.review(id, q.q, answer), (text) => {
      reviewing = false;
      if (text) { item.a = text; item.score = parseScore(text); }
      el('ivAvg').textContent = 'Avg ' + (avgScore() ?? '–');
      el('ivNext').disabled = false;
      persist();
    });
  }

  function next() {
    if (iv.idx < iv.questions.length - 1) { iv.idx++; render(); }
    else finish();
  }

  async function persist() {
    if (!iv || !iv.items.length) return;
    const avg = avgScore();
    await window.api.saveSession({
      id: iv.id,
      title: `${iv.title}${avg ? ` · avg ${avg}/10` : ''}`,
      startedAt: iv.startedAt,
      items: iv.items,
      overall: iv.overall || ''
    });
  }

  function finish() {
    if (rec) stopRec();
    speechSynthesis.cancel();
    clearInterval(timerInt);
    const answered = iv.items.filter((i) => i.you !== '(skipped)').length;
    const avg = avgScore();
    el('ivResTitle').textContent = 'Interview complete';
    el('ivStats').innerHTML = `
      <div class="stat"><b>${avg ?? '–'}</b><span>Avg score /10</span></div>
      <div class="stat"><b>${answered}/${iv.questions.length}</b><span>Answered</span></div>
      <div class="stat"><b>${fmt(Date.now() - iv.startedAt)}</b><span>Time</span></div>`;
    const feed = el('ivSummary');
    feed.innerHTML = '';
    iv.items.forEach((i) => makeCard(feed, { q: i.q, you: i.you, a: i.score != null ? `**Score: ${i.score}/10**` : '', tag: 'Q' }));
    el('ivOverall').disabled = !iv.items.length;
    show('result');
    persist();
  }

  // ---------- wiring ----------
  el('ivFocus').onchange = () => { el('ivCustom').hidden = el('ivFocus').value !== 'custom'; };
  el('ivStart').onclick = start;
  el('ivSpeak').onclick = () => { const v = el('ivVoice').value; el('ivVoice').value = 'on'; speak(iv.questions[iv.idx].q); el('ivVoice').value = v; };
  el('ivHint').onclick = () => {
    if (needKey('hints')) return;
    el('ivHintOut').hidden = false;
    streamInto(el('ivHintOut'), (id) => window.api.hint(id, iv.questions[iv.idx].q));
  };
  el('ivRec').onclick = () => (rec ? stopRec() : startRec());
  el('ivSubmit').onclick = () => submit(false);
  el('ivSkip').onclick = () => submit(true);
  el('ivNext').onclick = next;
  el('ivEnd').onclick = () => { if (iv.items.length || confirm('You have not answered anything. End anyway?')) finish(); };
  el('ivAgain').onclick = () => { iv = null; show('setup'); };
  el('ivOverall').onclick = () => {
    el('ivOverall').disabled = true;
    const sess = { id: iv.id, title: iv.title, startedAt: iv.startedAt, items: iv.items };
    overallFeedback(sess, el('ivSummary'), () => { iv.overall = sess.overall; persist(); });
  };
  el('ivAnswer').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(false); });
})();
