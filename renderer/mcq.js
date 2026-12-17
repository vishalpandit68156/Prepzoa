// Prepzoa - MCQ practice quiz (you answer; explanation shown after each question).
(function () {
  const KEYS = ['A', 'B', 'C', 'D'];
  let quiz = null; // { questions, idx, results[], startedAt, endedAt, topic }
  let timerInt = null;

  const el = (id) => document.getElementById(id);
  const show = (which) => {
    el('mcqSetup').hidden = which !== 'setup';
    el('mcqQuiz').hidden = which !== 'quiz';
    el('mcqResult').hidden = which !== 'result';
  };
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  el('mcqTopic').onchange = () => { el('mcqCustom').hidden = el('mcqTopic').value !== 'custom'; };

  function topicName() {
    const sel = el('mcqTopic').value;
    return sel === 'custom' ? (el('mcqCustom').value.trim() || 'General computer science') : sel;
  }

  async function getQuestions() {
    const topic = topicName();
    const count = Number(el('mcqCount').value);
    const fromBank = () => {
      const pool = MCQ_BANK.filter((q) => topic === 'Mixed' || q.t === topic);
      return shuffle(pool.length ? pool : MCQ_BANK).slice(0, count);
    };
    if (el('mcqSource').value === 'bank' || !settings.hasApiKey) {
      if (el('mcqSource').value === 'ai' && !settings.hasApiKey) banner('No API key, using the built-in question bank.');
      return fromBank();
    }
    const res = await window.api.mcqGenerate(topic === 'Mixed' ? 'Mixed: aptitude, DSA, DBMS, OS, OOP, networks' : topic, count, el('mcqDiff').value);
    if (res.error) { banner('Could not generate AI questions, using the built-in bank. (' + res.error + ')', true); return fromBank(); }
    return res.questions;
  }

  async function start() {
    el('mcqStart').disabled = true;
    el('mcqStart').textContent = 'Loading…';
    const questions = await getQuestions();
    el('mcqStart').disabled = false;
    el('mcqStart').textContent = 'Start quiz';
    begin(questions);
  }

  function begin(questions) {
    quiz = { questions, idx: 0, results: questions.map(() => null), startedAt: Date.now(), endedAt: null, topic: topicName() };
    show('quiz');
    clearInterval(timerInt);
    timerInt = setInterval(tick, 500);
    tick();
    render();
  }

  function tick() {
    if (!quiz) return;
    const s = Math.floor(((quiz.endedAt || Date.now()) - quiz.startedAt) / 1000);
    el('mcqTimer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function render() {
    const q = quiz.questions[quiz.idx];
    const r = quiz.results[quiz.idx];
    const n = quiz.questions.length;
    el('mcqProgress').textContent = `Q ${quiz.idx + 1}/${n}`;
    el('mcqBar').style.width = `${(quiz.idx / n) * 100}%`;
    el('mcqLiveScore').textContent = `✓ ${quiz.results.filter((x) => x && x.correct).length}`;
    el('mcqQ').textContent = q.q;
    const opts = el('mcqOpts');
    opts.innerHTML = '';
    q.options.forEach((o, i) => {
      const b = document.createElement('button');
      b.className = 'opt';
      b.innerHTML = `<span class="k">${KEYS[i]}</span><span></span>`;
      b.lastChild.textContent = o;
      b.onclick = () => { if (!quiz.results[quiz.idx]) pick(i); };
      opts.appendChild(b);
    });
    el('mcqExplain').hidden = true;
    if (r) reveal(r);
    el('mcqNext').textContent = quiz.idx === n - 1 ? 'Finish ✓' : 'Next →';
  }

  function pick(i) {
    const q = quiz.questions[quiz.idx];
    const r = { picked: i, correct: i === q.answer };
    quiz.results[quiz.idx] = r;
    reveal(r);
    el('mcqLiveScore').textContent = `✓ ${quiz.results.filter((x) => x && x.correct).length}`;
  }

  function reveal(r) {
    const q = quiz.questions[quiz.idx];
    [...el('mcqOpts').children].forEach((b, i) => {
      b.disabled = true;
      if (i === q.answer) b.classList.add('correct');
      if (i === r.picked && !r.correct) b.classList.add('wrong');
    });
    const ex = el('mcqExplain');
    ex.hidden = false;
    ex.innerHTML = '';
    const head = document.createElement('div');
    head.innerHTML = `<b>${r.correct ? '✓ Correct' : '✗ Wrong'}</b>`;
    ex.appendChild(head);
    if (q.explanation) { const d = document.createElement('div'); d.className = 'muted'; d.textContent = q.explanation; ex.appendChild(d); }
  }

  function next() {
    if (quiz.idx < quiz.questions.length - 1) { quiz.idx++; render(); }
    else finish();
  }

  function finish() {
    if (!quiz) return;
    quiz.endedAt = Date.now();
    clearInterval(timerInt);
    const n = quiz.questions.length;
    const correct = quiz.results.filter((r) => r && r.correct).length;
    const attempted = quiz.results.filter(Boolean).length;
    const secs = Math.round((quiz.endedAt - quiz.startedAt) / 1000);
    el('mcqResTitle').textContent = `Result: ${correct}/${n}`;
    el('mcqStats').innerHTML = `
      <div class="stat"><b>${Math.round((correct / n) * 100)}%</b><span>Score</span></div>
      <div class="stat"><b>${attempted}/${n}</b><span>Attempted</span></div>
      <div class="stat"><b>${Math.floor(secs / 60)}m ${secs % 60}s</b><span>Time</span></div>`;
    const rv = el('mcqReview');
    rv.innerHTML = '';
    quiz.questions.forEach((q, i) => {
      const r = quiz.results[i];
      const d = document.createElement('div');
      d.className = 'rv' + (r && r.correct ? '' : ' bad');
      const t = document.createElement('div');
      t.textContent = `${i + 1}. ${q.q}`;
      const a = document.createElement('span');
      a.className = 'muted';
      a.textContent = `Correct: ${KEYS[q.answer]}) ${q.options[q.answer]}` + (r ? (r.correct ? '' : ` · Your pick: ${KEYS[r.picked]}`) : ' · skipped');
      d.append(t, a);
      rv.appendChild(d);
    });
    show('result');
    window.api.saveSession({
      id: 'mcq-' + quiz.startedAt.toString(36),
      title: `MCQ · ${quiz.topic} · ${correct}/${n} in ${Math.floor(secs / 60)}m${secs % 60}s`,
      startedAt: quiz.startedAt,
      items: quiz.questions.map((q, i) => {
        const r = quiz.results[i];
        return {
          id: 'q' + i, kind: 'mcq', q: q.q,
          a: `Correct: ${KEYS[q.answer]}) ${q.options[q.answer]}. ${q.explanation || ''}`,
          you: r ? `${KEYS[r.picked]}) ${q.options[r.picked]} ${r.correct ? '✓' : '✗'}` : 'skipped',
          ts: quiz.startedAt
        };
      })
    });
  }

  el('mcqStart').onclick = start;
  el('mcqNext').onclick = next;
  el('mcqEnd').onclick = finish;
  el('mcqRetry').onclick = () => begin(quiz.questions);
  el('mcqNew').onclick = () => { quiz = null; show('setup'); };

  document.addEventListener('keydown', (e) => {
    if (el('view-mcq').hidden || el('mcqQuiz').hidden || !quiz) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const k = e.key.toUpperCase();
    const i = KEYS.indexOf(k) >= 0 ? KEYS.indexOf(k) : ['1', '2', '3', '4'].indexOf(k);
    if (i >= 0 && !quiz.results[quiz.idx]) pick(i);
    else if (e.key === 'Enter') next();
  });
})();
