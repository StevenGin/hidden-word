/* Hidden Word — party edition.
 * index.html          → host / setter view (laptop)
 * index.html?view=tv  → public display (TV). Never receives the hidden word until it's revealed.
 * Windows sync via BroadcastChannel + postMessage + localStorage (works from file:// and https). */
(function () {
  'use strict';
  const VERSION = 'v14';  // bump with the ?v= numbers in index.html on every release
  const IS_TV = new URLSearchParams(location.search).get('view') === 'tv';
  const KEY_STATE = 'hw-state-v1', KEY_PUB = 'hw-public-v1';
  const $app = document.getElementById('app');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  let chan = null;
  try { chan = new BroadcastChannel('hidden-word'); } catch (e) { /* older browsers */ }

  const DEFAULTS = {
    rounds: 2, maxAttempts: 20, hintSeconds: 180, missBonus: 10, guessSeconds: 75, threshold: 95, hitRank: 50, closeBar: 0.5, secondaryBonus: 3, showAttempts: true, autoGuess: true,
    guessPoints: [1, 1, 1], setterPoints: [1, 2, 3], doubleRound2: true,
  };


  /* ============================== HOST ============================== */
  function initHost() {
    document.body.classList.add('host');
    const engine = new HW.Engine(window.HW_DATA, window.HW_SYN, window.HW_REAL);
    if (window.HW_NOUNS) engine.nouns = window.HW_NOUNS;
    engine.setMeanings(window.HW_MEANINGS);
    const DOUBLE = new Set(window.HW_DOUBLE || []);
    let S = load();
    let history = [];
    let tvWin = null;
    let ui = { peek: false, envelopeOpen: false, msg: '', msgKind: '', focusGuess: 0, showScores: false };

    function load() { try { return JSON.parse(localStorage.getItem(KEY_STATE)); } catch (e) { return null; } }
    function save() { try { localStorage.setItem(KEY_STATE, JSON.stringify(S)); } catch (e) { } }

    function commit(fn) {
      history.push(JSON.stringify(S));
      if (history.length > 80) history.shift();
      fn(S);
      save(); publish(); render();
    }
    function undo() {
      if (!history.length) return;
      S = JSON.parse(history.pop());
      if (S && S.autoGuessAt) S.autoGuessAt = null; // after undo, start guessing by hand
      if (S && S.settings) { engine.setHitRank(S.settings.hitRank); engine.setCloseBar(S.settings.closeBar); engine.setSecondaryBonus(S.settings.secondaryBonus); }
      ui.msg = 'Undone.'; ui.msgKind = '';
      save(); publish(); render();
    }

    const setter = () => S.players[S.order[S.pos]];
    const mult = () => (S.round > 1 && S.settings.doubleRound2) ? 2 : 1;
    const stageAttempts = () => S.attempts.filter(h => h.stage === S.stage);
    const timeLeft = () => S.pausedLeft != null ? S.pausedLeft : Math.max(0, (S.endsAt || 0) - now());

    function publicState() {
      if (!S || S.phase === 'setup' || !S.players) return { phase: 'setup', sent: now() };
      const revealed = S.phase === 'turnEnd' || S.phase === 'gameOver';
      return {
        phase: S.phase, players: S.players.map(p => ({ name: p.name, score: p.score, cpu: !!p.cpu })),
        order: S.order, pos: S.pos, round: S.round, rounds: S.settings.rounds, stage: S.stage,
        hints: S.hints, attemptCount: (S.attempts || []).filter(a => a.stage === S.stage).length,
        attempts: (S.settings.showAttempts !== false) ? (S.attempts || []).filter(a => !S.hints.some(h => h.word === a.word)) : null,
        endReason: S.endReason, endsAt: S.endsAt, pausedLeft: S.pausedLeft,
        lastResult: S.lastResult, mult: mult(), settings: S.settings,
        word: revealed ? S.word : null, nearest: revealed ? S.nearest : null, sent: now(),
        guesses: S.phase === 'judge' ? guessers().map(i => ({ name: S.players[i].name, ...(S.guesses[i] || {}) })).filter(g => g.word !== undefined) : null,
        recap: S.phase === 'gameOver' ? S.recap : null, practice: !!S.practice, rulesOnTV: !!S.rulesOnTV,
      };
    }
    function publish() {
      const pub = publicState();
      try { localStorage.setItem(KEY_PUB, JSON.stringify(pub)); } catch (e) { }
      if (chan) chan.postMessage(pub);
      if (tvWin && !tvWin.closed) try { tvWin.postMessage({ hw: pub }, '*'); } catch (e) { }
    }
    if (chan) chan.onmessage = ev => { if (ev.data === 'hello') publish(); };
    window.addEventListener('message', ev => { if (ev.data === 'hw-hello') { if (ev.source) tvWin = ev.source; publish(); } });

    function openTV() {
      const url = location.href.split('#')[0].split('?')[0] + '?view=tv';
      tvWin = window.open(url, 'hidden-word-tv', 'width=1280,height=720');
      setTimeout(publish, 500);
    }

    /* ---------- game actions ---------- */
    function startGame(names, settings) {
      engine.setHitRank(settings.hitRank); engine.setCloseBar(settings.closeBar); engine.setSecondaryBonus(settings.secondaryBonus);
      // Custom words are guaranteed a place, spread across envelopes; the rest are random
      const custom = shuffle((settings.customWords || []).filter(w => engine.has(w))).slice(0, names.length * 5);
      const pool = shuffle(engine.nouns.filter(w => !custom.includes(w)));
      const envs = names.map(() => []);
      custom.forEach((w, i) => envs[i % names.length].push(w));
      // Every envelope gets at least two double-meaning words (the most interesting to play)
      const doubles = shuffle(pool.filter(w => DOUBLE.has(w)));
      for (let k = 0; k < 2; k++) envs.forEach(e => { if (e.filter(w => DOUBLE.has(w)).length < 2 && e.length < 5 && doubles.length) { const d = doubles.pop(); e.push(d); pool.splice(pool.indexOf(d), 1); } });
      envs.forEach(e => { while (e.length < 5) e.push(pool.pop()); shuffle(e); });
      commit(() => {
        S = {
          settings, players: names.map((n, i) => ({ name: n, score: 0, envelope: envs[i], used: [] })),
          order: shuffle(names.map((_, i) => i)), pos: 0, round: 1, stage: 1, phase: 'pick',
          word: null, hints: [], attempts: [], endReason: null, endsAt: null, pausedLeft: null,
          lastResult: null, nearest: null, guesses: {}, stageLog: [], log: [], rulesOnTV: true,
        };
      });
      // commit() pushed the pre-game state; keep undo from wiping a fresh game into nothing
      ui = { ...ui, peek: false, envelopeOpen: false, msg: '' };
    }

    // Practice: the computer is the setter for one turn; everyone else guesses. Teaches the game.
    function startPractice(names, settings) {
      engine.setHitRank(settings.hitRank); engine.setCloseBar(settings.closeBar); engine.setSecondaryBonus(settings.secondaryBonus);
      const word = shuffle(engine.nouns.slice())[0];
      engine.profile(word);
      commit(() => {
        const players = names.map(n => ({ name: n, score: 0, envelope: [], used: [] }));
        players.push({ name: 'Computer', score: 0, envelope: [word], used: [word], cpu: true });
        S = {
          settings: { ...settings, rounds: 1, autoGuess: true }, practice: true, players,
          order: [players.length - 1], pos: 0, round: 1, stage: 1, phase: 'ready',
          word, hints: [], attempts: [], endReason: null, endsAt: null, pausedLeft: null,
          lastResult: null, nearest: null, guesses: {}, stageLog: [], log: [], rulesOnTV: true,
        };
      });
      ui = { ...ui, peek: false, envelopeOpen: false, msg: '' };
    }

    // The computer's hint: a 95%+ word that isn't a synonym. Stage 1 picks the least obvious
    // passing word, stage 2 a middle one, stage 3 the most obvious.
    function cpuHint() {
      commit(s => {
        const used = new Set(s.hints.map(h => h.word));
        const cands = engine.nearest(s.word, 300, x => used.has(x) || engine.isSynonym(s.word, x))
          .map(x => ({ word: x, score: engine.score(s.word, x) })).filter(c => c.score >= s.settings.threshold)
          .sort((a, b) => a.score - b.score);
        let h = cands.length ? cands[[0, cands.length >> 1, cands.length - 1][s.stage - 1]] : null;
        if (!h) { const w = engine.nearest(s.word, 1, x => used.has(x))[0]; h = { word: w, score: engine.score(s.word, w) }; }
        s.rulesOnTV = false;
        revealHint(s, { word: h.word, score: h.score, stage: s.stage }, 'hit');
      });
    }

    function chooseWord(w) {
      commit(s => {
        s.word = w; setter().used.push(w); s.phase = 'ready'; s.stage = 1; s.hints = []; s.attempts = []; s.stageLog = []; s.guesses = {};
        s.lastResult = null;
      });
      engine.profile(w);
      ui.envelopeOpen = false; ui.peek = false;
    }

    function startHints() {
      commit(s => { s.rulesOnTV = false; s.phase = 'hints'; s.endsAt = now() + s.settings.hintSeconds * 1000; s.pausedLeft = null; s.endReason = null; });
      setTimeout(() => { const i = document.getElementById('hint'); if (i) i.focus(); }, 0);
    }

    function submitHint(raw) {
      const w = HW.normalize(raw);
      ui.msgKind = 'bad';
      if (!w) return;
      if (!/^[a-z]+$/.test(w)) { ui.msg = 'One word, letters only. (Not counted.)'; return render(); }
      if (HW.formClash(S.word, w)) { ui.msg = `“${w}” is too close in spelling to the hidden word. (Not counted.)`; return render(); }
      if (S.hints.some(h => h.word === w) || S.attempts.some(h => h.word === w)) { ui.msg = `You already tried “${w}”. (Not counted.)`; return render(); }
      if (!engine.has(w)) { ui.msg = `“${w}” isn't in the word list. Try a more common word. (Not counted.)`; return render(); }
      const score = engine.score(S.word, w);
      commit(s => {
        s.attempts.push({ word: w, score, stage: s.stage });
        if (score >= s.settings.threshold) {
          ui.msg = ''; ui.msgKind = '';
          revealHint(s, { word: w, score, stage: s.stage }, 'hit');
        } else if (stageAttempts().length >= s.settings.maxAttempts) {
          autoHint(s, 'attempts');
        } else {
          const bonus = s.settings.missBonus ?? 10;
          if (bonus > 0) { if (s.pausedLeft != null) s.pausedLeft += bonus * 1000; else if (s.endsAt) s.endsAt += bonus * 1000; }
          ui.msg = `“${w}” scored ${score}%. Needs ${s.settings.threshold}%. Keep trying.${bonus > 0 ? ` (+${bonus}s)` : ''}`; ui.msgKind = '';
        }
      });
    }

    function revealHint(s, hint, reason) {
      s.hints.push(hint);
      s.phase = 'hintsDone'; s.endsAt = null; s.pausedLeft = null; s.endReason = reason;
      s.autoGuessAt = s.settings.autoGuess !== false ? now() + 4000 : null;
    }

    // Setter failed: the game reveals the closest word to the hidden word that hasn't been revealed yet.
    function autoHint(s, reason) {
      const used = new Set(s.hints.map(h => h.word));
      const w = engine.nearest(s.word, 1, x => used.has(x))[0];
      ui.msg = ''; ui.msgKind = '';
      revealHint(s, { word: w, score: engine.score(s.word, w), stage: s.stage, auto: true }, reason);
    }

    function startGuess() { commit(s => { s.autoGuessAt = null; s.phase = 'guess'; s.endsAt = now() + s.settings.guessSeconds * 1000; s.pausedLeft = null; }); }
    function toJudge() { ui.focusGuess = 0; commit(s => { s.phase = 'judge'; s.endsAt = null; s.pausedLeft = null; s.guesses = {}; }); }

    const guessers = () => S.order.length && S.practice
      ? S.players.map((p, i) => i).filter(i => !S.players[i].cpu)
      : S.players.map((p, i) => i).filter(i => i !== S.order[S.pos]);

    // Same word, or its plural/singular, counts as correct
    function isCorrect(g) {
      const t = S.word;
      return g === t || [t + 's', t + 'es', t.replace(/y$/, 'ies')].includes(g) || [g + 's', g + 'es', g.replace(/y$/, 'ies')].includes(t);
    }
    function setGuess(i, raw) {
      const w = HW.normalize(raw);
      commit(s => {
        s.guesses = s.guesses || {};
        s.guesses[i] = w ? { word: w, score: w === s.word ? 100 : engine.score(s.word, w), correct: isCorrect(w) } : { word: '', score: null, correct: false };
      });
    }
    function toggleGuess(i) {
      commit(s => { const g = s.guesses[i] || { word: '', score: null, correct: false }; g.correct = !g.correct; s.guesses[i] = g; });
    }

    function judge() {
      const winners = Object.keys(S.guesses || {}).filter(k => S.guesses[k].correct).map(Number);
      commit(s => {
        const m = mult(), st = s.stage;
        s.stageLog.push({ stage: st, hint: s.hints[s.hints.length - 1], tries: s.attempts.filter(a => a.stage === st).length,
          guesses: guessers().map(i => ({ name: s.players[i].name, ...(s.guesses[i] || { word: '', score: null, correct: false }) })) });
        s.guesses = {};
        if (winners.length) {
          const pts = s.practice ? 0 : s.settings.guessPoints[st - 1] * m;
          winners.forEach(i => s.players[i].score += pts);
          s.lastResult = { type: 'guessed', names: winners.map(i => s.players[i].name), pts, stage: st };
          finishTurn(s);
        } else {
          const pts = s.settings.setterPoints[st - 1] * m;
          setter().score += pts;
          s.lastResult = { type: 'survived', name: setter().name, pts: s.practice ? 0 : pts, stage: st };
          if (s.practice) setter().score -= pts;
          if (st < 3) { s.stage = st + 1; s.phase = 'ready'; }
          else finishTurn(s);
        }
      });
    }

    function finishTurn(s) {
      s.phase = 'turnEnd'; s.nearest = engine.nearest(s.word, 8); s.endsAt = null;
      s.log.push({ round: s.round, setter: setter().name, word: s.word, hints: s.hints, attempts: s.attempts, stages: s.stageLog, result: s.lastResult });
    }

    // End-of-game highlights, from the turn log
    function computeRecap(s) {
      const r = {};
      const survived = [], correctBy = {}, survivedBy = {};
      for (const t of s.log) for (const st of t.stages) {
        const anyRight = st.guesses.some(g => g.correct);
        st.guesses.forEach(g => { if (g.correct) correctBy[g.name] = (correctBy[g.name] || 0) + 1; });
        if (!anyRight) {
          survivedBy[t.setter] = (survivedBy[t.setter] || 0) + 1;
          if (st.hint && !st.hint.auto) survived.push({ hint: st.hint.word, score: st.hint.score, setter: t.setter, word: t.word, stage: st.stage });
        }
      }
      if (survived.length) r.sneakiest = survived.sort((a, b) => a.score - b.score)[0];
      const hits = t => new Set(t.hints.map(h => h.word));
      const misses = s.log.flatMap(t => t.attempts.filter(a => !hits(t).has(a.word)).map(a => ({ ...a, setter: t.setter, hidden: t.word })));
      if (misses.length) r.closestMiss = misses.sort((a, b) => b.score - a.score)[0];
      const top = obj => { const m = Math.max(0, ...Object.values(obj)); return m ? { names: Object.keys(obj).filter(k => obj[k] === m), n: m } : null; };
      r.sharpest = top(correctBy); r.toughest = top(survivedBy);
      const tries = s.log.flatMap(t => t.stages.filter(st => st.hint && !st.hint.auto).map(st => ({ setter: t.setter, tries: st.tries, hint: st.hint.word, word: t.word })));
      if (tries.length) r.fastest = tries.sort((a, b) => a.tries - b.tries)[0];
      return r;
    }

    function downloadLog() {
      const data = { game: 'Hidden Word', version: VERSION, date: new Date().toISOString(), settings: S.settings,
        final: S.players.filter(p => !p.cpu).map(p => ({ name: p.name, score: p.score })), turns: S.log };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `hidden-word-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a); a.click(); a.remove();
    }

    function nextTurn() {
      commit(s => {
        s.pos++;
        if (s.pos >= s.order.length) { s.pos = 0; s.round++; }
        s.word = null; s.hints = []; s.attempts = []; s.stage = 1; s.lastResult = null; s.nearest = null; s.endReason = null;
        s.stageLog = []; s.guesses = {};
        s.phase = s.round > s.settings.rounds ? 'gameOver' : 'pick';
        if (s.phase === 'gameOver') { s.round = s.settings.rounds; s.recap = s.practice ? null : computeRecap(s); }
      });
      ui.envelopeOpen = false; ui.peek = false;
    }

    function togglePause() {
      commit(s => {
        if (s.pausedLeft != null) { s.endsAt = now() + s.pausedLeft; s.pausedLeft = null; }
        else { s.pausedLeft = Math.max(0, s.endsAt - now()); }
      });
    }
    function addTime(sec) { commit(s => { if (s.pausedLeft != null) s.pausedLeft += sec * 1000; else s.endsAt += sec * 1000; }); }
    function adjust(i, d) { commit(s => { s.players[i].score += d; }); }

    function tick() {
      if (S && S.phase === 'hintsDone' && S.autoGuessAt) {
        if (now() >= S.autoGuessAt) return startGuess();
        const el = document.getElementById('autoTimer');
        if (el) el.textContent = Math.ceil((S.autoGuessAt - now()) / 1000);
        return;
      }
      if (!S || S.pausedLeft != null || !S.endsAt) return;
      if (now() >= S.endsAt) {
        if (S.phase === 'hints') commit(s => autoHint(s, 'time'));
        else if (S.phase === 'guess') toJudge();
      } else {
        const el = document.getElementById('timer');
        if (el) el.textContent = fmt(timeLeft());
      }
    }
    setInterval(tick, 200);

    /* ---------- rendering ---------- */
    function render() {
      if (!S || S.phase === 'setup') return renderSetup();
      const sp = setter();
      const timed = S.phase === 'hints' || S.phase === 'guess';
      const inTurn = ['ready', 'hints', 'hintsDone', 'guess', 'judge'].includes(S.phase);
      $app.innerHTML = `
        <header class="topbar">
          <div class="status">${S.practice ? 'Practice' : `Round ${S.round}/${S.settings.rounds}`}${mult() > 1 ? ' <span class="x2">×2</span>' : ''}${inTurn ? ` · Stage ${S.stage}/3` : ''} · Setter <b class="accent">${esc(sp.name)}</b></div>
          <div class="tools">
            ${timed ? `<span id="timer" class="timer ${S.pausedLeft != null ? 'paused' : ''}">${fmt(timeLeft())}</span>
              <button data-act="pause" title="Pause / resume">${S.pausedLeft != null ? '▶' : '❚❚'}</button><button data-act="add30">+30s</button><span class="sep"></span>` : ''}
            <button data-act="rules" class="${S.rulesOnTV ? 'on' : ''}" title="Show the rules on the TV">Rules on TV</button>
            <button data-act="scores" class="${ui.showScores ? 'on' : ''}">Scores</button>
            <button data-act="tv">TV window</button>
            <button data-act="undo" ${history.length ? '' : 'disabled'}>Undo</button>
            <button data-act="reset" class="danger">End</button>
          </div>
        </header>
        ${ui.showScores ? `<div class="drawer"><ol class="scorelist">${S.order.map(i => {
          const p = S.players[i];
          if (p.cpu) return '';
          return `<li class="${i === S.order[S.pos] ? 'is-setter' : ''}"><span>${esc(p.name)}</span>
            <span class="adj"><button data-act="adj" data-i="${i}" data-d="-1">−</button><b>${p.score}</b><button data-act="adj" data-i="${i}" data-d="1">+</button></span></li>`;
        }).join('')}</ol><p class="small">In setter order. Use ± to fix mistakes.</p></div>` : ''}
        <main class="hostsolo"><section class="panel">${phasePanel()}</section></main>`;
      bind();
    }

    function wordBox() {
      if (S.practice && S.phase !== 'turnEnd') return '';
      return `<div class="wordbox"><span class="lbl">Your word</span>
        <span class="hidden-word ${ui.peek ? '' : 'blur'}">${esc(S.word)}</span>
        <button data-act="peek" class="ghost">${ui.peek ? 'Hide' : 'Show'}</button></div>`;
    }

    // Compact list of this turn's tries (same information the TV shows)
    function triesView() {
      const hits = new Set(S.hints.map(h => h.word));
      const items = S.hints.map(h => `<span class="chip ${h.auto ? 'auto' : 'hit'}">${esc(h.word)} <b>${h.score.toFixed(1)}</b>${h.auto ? ' auto' : ''}</span>`)
        .concat(S.attempts.filter(a => !hits.has(a.word)).slice().reverse()
          .map(a => `<span class="chip ${a.stage === S.stage && S.phase === 'hints' ? 'fresh' : ''}">${esc(a.word)} <b>${a.score.toFixed(1)}</b></span>`));
      return items.length ? `<div class="chips">${items.join('')}</div>` : '';
    }

    const enterKey = '<kbd>Enter</kbd>';

    function phasePanel() {
      const sp = setter();
      switch (S.phase) {
        case 'pick': {
          if (!ui.envelopeOpen) return `<div class="center">
            <h2>Pass the laptop to <span class="accent">${esc(sp.name)}</span></h2>
            <div class="env-host">${envelopeArt(esc(sp.name), 'sealed', 0)}</div>
            <p>Only ${esc(sp.name)} should look at this screen from here on.</p>
            <button class="big primary" data-act="openEnv" data-primary>I'm ${esc(sp.name)}, open my envelope ${enterKey}</button></div>`;
          const left = sp.envelope.filter(w => !sp.used.includes(w));
          const fresh = ui.envAnimated !== S.round + '-' + S.pos; ui.envAnimated = S.round + '-' + S.pos;
          return `<div class="center"><h2>${esc(sp.name)}, pick your hidden word</h2>
            <div class="env-host small">${envelopeArt('', fresh ? 'opening' : 'open', 0)}</div>
            <div class="cards ${fresh ? 'deal' : ''}">${left.map((w, i) => `<button class="wcard" style="--i:${i};--n:${left.length}" data-act="choose" data-w="${esc(w)}"><span class="w">${esc(w)}</span>${DOUBLE.has(w) ? '<span class="dbl">two meanings</span>' : ''}</button>`).join('')}</div></div>
            ${left.some(w => DOUBLE.has(w)) ? '<p class="small">Words marked <b>two meanings</b> can reach 95% through either meaning: hint at one while everyone chases the other.</p>' : ''}
            <p class="small">Words you don't pick now stay in your envelope for later rounds.</p>`;
        }
        case 'ready': {
          const lr = S.lastResult;
          if (S.practice) return `${lr && lr.type === 'survived' ? `<div class="banner good">Nobody got it yet: on to stage ${S.stage}</div>` : ''}
            <p class="eyebrow-host">Practice round</p>
            <h2>The computer picked a secret word. Stage ${S.stage} of 3</h2>
            <p class="lead">It will show one 95%+ hint. Everyone writes a guess on paper; then type the guesses in here. ${S.stage === 1 ? 'The rules are on the TV.' : 'Each stage adds a closer hint.'}</p>
            <button class="big primary" data-act="cpuHint" data-primary>Show the computer's hint ${enterKey}</button>`;
          return `${lr && lr.type === 'survived' ? `<div class="banner good">Nobody got it: ${esc(lr.name)} +${lr.pts}</div>` : ''}
            ${wordBox()}
            <h2>Stage ${S.stage} of 3</h2>
            <p class="lead">Type hints until one scores <b>${S.settings.threshold}%+</b>. ${S.settings.maxAttempts} tries, ${fmt(S.settings.hintSeconds * 1000)}.
            ${(S.settings.showAttempts !== false) ? 'Every miss shows on the TV.' : 'Misses stay private.'}</p>
            <button class="big primary" data-act="startHints" data-primary>Start stage ${S.stage} ${enterKey}</button>
            ${triesView()}`;
        }
        case 'hints': {
          const n = stageAttempts().length;
          return `${wordBox()}
            <div class="trycount">Try <b>${n + 1}</b> / ${S.settings.maxAttempts}</div>
            <form id="hintForm" class="hintform big" autocomplete="off">
              <input id="hint" placeholder="Type a hint, press Enter" autocapitalize="off" spellcheck="false">
            </form>
            <div class="msg big ${ui.msgKind}">${esc(ui.msg)}</div>
            ${triesView()}
            <p><button data-act="giveUp" class="ghost">Give up (the game picks the closest word)</button></p>`;
        }
        case 'hintsDone': {
          const c = S.hints[S.hints.length - 1];
          const n = stageAttempts().length;
          const why = { hit: `Found in ${n} ${n === 1 ? 'try' : 'tries'}`, attempts: 'Out of tries: the game picked this', time: 'Out of time: the game picked this', giveUp: 'The game picked this' }[S.endReason] || '';
          return `<p class="eyebrow-host">${why}</p>
            <div class="bigword ${c.auto ? 'bad' : ''}">${esc(c.word)} <span>${c.score}%</span></div>
            <button class="big primary" data-act="startGuess" data-primary>${S.autoGuessAt ? `Guessing starts in <span id="autoTimer">${Math.max(1, Math.ceil((S.autoGuessAt - now()) / 1000))}</span>… start now` : 'Start guessing'} ${enterKey}</button>
            ${triesView()}`;
        }
        case 'guess':
          return `<h2>Guessing: ${S.practice ? 'everyone' : 'everyone else'} writes on paper</h2>
            <button class="big" data-act="judgeNow" data-primary>Everyone's done ${enterKey}</button>
            ${triesView()}`;
        case 'judge': {
          const G = S.guesses || {}, list = guessers();
          return `${wordBox()}<h2>Who got it?</h2>
            <p class="lead">Tap everyone who wrote the right word, then press Enter. Want the TV to show a guess and its score? Type it in the box (optional).</p>
            <div class="guessrows">${list.map((i, k) => {
              const g = G[i] || {};
              const info = g.word ? (g.correct ? 'matches' : g.score != null ? g.score.toFixed(1) + '%' : 'not in list') : '';
              return `<form class="guessrow" data-guess="${i}" data-k="${k}" autocomplete="off">
                <button type="button" class="gtoggle ${g.correct ? 'ok' : ''}" data-act="toggleGuess" data-i="${i}">${g.correct ? '✓ ' : ''}${esc(S.players[i].name)}</button>
                <input data-ginput="${k}" value="${g.word ? esc(g.word) : ''}" placeholder="their guess (optional)" autocapitalize="off" spellcheck="false">
                <span class="ginfo">${info}</span></form>`;
            }).join('')}</div>
            <p class="small">${S.practice ? 'Practice: no points.' : `Right this stage: +${S.settings.guessPoints[S.stage - 1] * mult()} each. If nobody's right, ${esc(sp.name)} gets +${S.settings.setterPoints[S.stage - 1] * mult()}${S.stage < 3 ? ' and you go to stage ' + (S.stage + 1) : ''}.`}</p>
            <button class="big primary" data-act="judge" data-primary id="confirmBtn">${Object.values(G).some(g => g.correct) ? 'Confirm' : 'Nobody got it'} ${enterKey}</button>`;
        }
        case 'turnEnd': {
          const lr = S.lastResult;
          const isLast = S.pos + 1 >= S.order.length && S.round >= S.settings.rounds;
          const next = S.pos + 1 < S.order.length ? S.players[S.order[S.pos + 1]].name : S.players[S.order[0]].name;
          return `<h2>The word was <span class="accent">${esc(S.word)}</span></h2>
            <p>${lr.type === 'guessed' ? `${lr.names.map(esc).join(', ')} got it in stage ${lr.stage} (+${lr.pts} each).` : `${esc(lr.name)} survived all 3 stages!`}</p>
            <button class="big primary" data-act="next" data-primary>${S.practice ? 'Finish practice' : isLast ? 'Show final results' : `Next turn: ${esc(next)}${S.pos + 1 >= S.order.length ? ` (round ${S.round + 1})` : ''}`} ${enterKey}</button>`;
        }
        case 'gameOver': {
          if (S.practice) return `<h2>Practice over</h2><p class="lead">Ready for the real thing? Each player will get an envelope of 5 words and take turns as the setter.</p>
            <button class="big primary" data-act="toSetup" data-primary>Set up the real game ${enterKey}</button>`;
          const ranked = S.players.slice().sort((a, b) => b.score - a.score);
          return `<h2>Game over!</h2><ol class="final">${ranked.map(p => `<li>${esc(p.name)} <b>${p.score}</b></li>`).join('')}</ol>
            <p class="lead">The TV is showing the highlights. Download the game log to keep a record (or to send it over for tuning the scoring).</p>
            <button class="big primary" data-act="rematch">Rematch (same players)</button> <button data-act="downloadLog">Download game log</button> <button data-act="reset">New game</button>`;
        }
      }
      return '';
    }

    function renderSetup() {
      const saved = (() => { try { return JSON.parse(localStorage.getItem('hw-setup')) || {}; } catch (e) { return {}; } })();
      const st = { ...DEFAULTS, ...(saved.v === 7 ? saved.settings : {}) };
      $app.innerHTML = `
        <main class="setup">
          <h1>Hidden Word <span class="ver">${VERSION}</span></h1>
          <p class="lead">A party version of the word-hiding game. This laptop is the setter's screen. Open the TV window and drag it to the TV.</p>
          <button data-act="tv" class="primary-outline">Open TV window</button>
          <form id="setupForm">
            <h3>Players (2–10, one per line)</h3>
            <textarea id="names" rows="7" placeholder="Alex&#10;Sam&#10;Jordan">${esc((saved.names || []).join('\n'))}</textarea>
            <h3>Your own envelope words <span class="small">(optional)</span></h3>
            <p class="small">Inside jokes, the birthday person's name, anything. Each one is guaranteed to land in someone's envelope. One word each, separated by commas or new lines.</p>
            <textarea id="customWords" rows="2" placeholder="tacos, karaoke, gandalf">${esc((saved.custom || []).join(', '))}</textarea>
            <h3>Settings</h3>
            <div class="grid">
              <label>Rounds <input type="number" id="rounds" min="1" max="4" value="${st.rounds}"></label>
              <label>Tries per stage before auto hint <input type="number" id="maxAttempts" min="1" max="100" value="${st.maxAttempts}"></label>
              <label>Hint time (sec) <input type="number" id="hintSeconds" min="15" max="900" value="${st.hintSeconds}"></label>
              <label>Seconds added per missed hint <input type="number" id="missBonus" min="0" max="120" value="${st.missBonus}"></label>
              <label>Guess time (sec) <input type="number" id="guessSeconds" min="10" max="600" value="${st.guessSeconds}"></label>
              <label>Score a hint must hit (%) <input type="number" id="threshold" min="50" max="100" value="${st.threshold}"></label>
              <label>Words that reach 95% (synonyms and plurals don't count) <input type="number" id="hitRank" min="2" max="200" value="${st.hitRank}"></label>
              <label>…or any hint at least this close (0–1, lower = easier) <input type="number" id="closeBar" min="0.2" max="0.9" step="0.05" value="${st.closeBar}"></label>
              <label>Bonus % for hints at a double word's other meaning <input type="number" id="secondaryBonus" min="0" max="10" step="0.5" value="${st.secondaryBonus}"></label>
              <label class="row"><input type="checkbox" id="showAttempts" ${st.showAttempts ? 'checked' : ''}> Show missed tries on the TV</label>
              <label class="row"><input type="checkbox" id="autoGuess" ${st.autoGuess ? 'checked' : ''}> Start guessing automatically after the hint</label>
              <label>Guesser points, stages 1/2/3 <input id="guessPoints" value="${st.guessPoints.join('/')}"></label>
              <label>Setter points, stages 1/2/3 <input id="setterPoints" value="${st.setterPoints.join('/')}"></label>
              <label class="row"><input type="checkbox" id="doubleRound2" ${st.doubleRound2 ? 'checked' : ''}> Double points after round 1</label>
            </div>
            <div class="msg bad" id="setupMsg"></div>
            <button class="big primary">Start game</button>
            <button type="button" class="big" id="practiceBtn">Practice round first</button>
            <p class="small">The practice round has the computer set one word so everyone learns how it works. No points.</p>
          </form>
          <details class="howto"><summary>How to play</summary>${HOWTO}</details>
          <details class="howto"><summary>Try the scorer</summary>
            <form id="tryForm" class="hintform" autocomplete="off"><input id="tryA" placeholder="hidden word"><input id="tryB" placeholder="hint"><button>Score</button></form>
            <div class="msg" id="tryMsg"></div>
          </details>
        </main>`;
      bind();
      // Read and check the setup form; returns null (with a message shown) if something's wrong
      const readSetup = practice => {
        const names = document.getElementById('names').value.split('\n').map(s => s.trim()).filter(Boolean);
        const m = document.getElementById('setupMsg');
        if (practice ? names.length < 1 : names.length < 2) { m.textContent = practice ? 'Enter at least one player.' : 'Enter 2 to 10 players.'; return; }
        if (names.length > 10) { m.textContent = 'Enter 2 to 10 players.'; return; }
        if (new Set(names.map(n => n.toLowerCase())).size !== names.length) { m.textContent = 'Player names must be unique.'; return; }
        const num = id => Number(document.getElementById(id).value);
        const pts = id => { const a = document.getElementById(id).value.split(/[\/,\s]+/).map(Number).filter(n => !isNaN(n)); return a.length === 3 ? a : null; };
        const settings = {
          rounds: num('rounds'), maxAttempts: num('maxAttempts'), missBonus: num('missBonus'), hintSeconds: num('hintSeconds'), guessSeconds: num('guessSeconds'),
          threshold: num('threshold'), hitRank: num('hitRank'), closeBar: num('closeBar'), secondaryBonus: num('secondaryBonus'), showAttempts: document.getElementById('showAttempts').checked, autoGuess: document.getElementById('autoGuess').checked,
          guessPoints: pts('guessPoints'), setterPoints: pts('setterPoints'),
          doubleRound2: document.getElementById('doubleRound2').checked,
        };
        if (!settings.guessPoints || !settings.setterPoints) { m.textContent = 'Points need three numbers, like 1/2/3.'; return; }
        const custom = [...new Set(document.getElementById('customWords').value.split(/[\s,]+/).map(HW.normalize).filter(Boolean))];
        const unknown = custom.filter(w => !engine.has(w));
        if (unknown.length) { m.textContent = `Not in the word list (try a more common spelling or another word): ${unknown.join(', ')}`; return; }
        if (custom.length > names.length * 5) { m.textContent = `Too many custom words: ${names.length} players have room for ${names.length * 5}.`; return; }
        settings.customWords = custom;
        localStorage.setItem('hw-setup', JSON.stringify({ v: 7, names, settings, custom }));
        return { names, settings };
      };
      document.getElementById('setupForm').onsubmit = e => {
        e.preventDefault();
        const r = readSetup(false); if (r) startGame(r.names, r.settings);
      };
      document.getElementById('practiceBtn').onclick = () => {
        const r = readSetup(true); if (r) startPractice(r.names, r.settings);
      };
      document.getElementById('tryForm').onsubmit = e => {
        e.preventDefault();
        const a = HW.normalize(document.getElementById('tryA').value), b = HW.normalize(document.getElementById('tryB').value);
        const out = document.getElementById('tryMsg');
        if (!engine.has(a)) { out.textContent = `“${a}” isn't in the word list.`; return; }
        if (!engine.has(b)) { out.textContent = `“${b}” isn't in the word list.`; return; }
        out.innerHTML = `<b>${esc(b)}</b> → <b>${esc(a)}</b>: ${engine.score(a, b)}% (#${engine.rank(a, b)} closest word)` +
          `<br><span class="small">Nearest to ${esc(a)}: ${engine.nearest(a, 10).map(esc).join(', ')}</span>`;
      };
    }

    function bind() {
      $app.querySelectorAll('[data-act]').forEach(b => b.onclick = e => {
        const d = b.dataset;
        switch (d.act) {
          case 'tv': return openTV();
          case 'scores': ui.showScores = !ui.showScores; return render();
          case 'undo': return undo();
          case 'reset':
            if (confirm('End this game and go back to setup? (Undo can bring it back.)')) commit(() => { S = { phase: 'setup' }; });
            return;
          case 'rematch': {
            const names = S.players.map(p => p.name); return startGame(names, S.settings);
          }
          case 'adj': return adjust(Number(d.i), Number(d.d));
          case 'openEnv': ui.envelopeOpen = true; return render();
          case 'choose': return chooseWord(d.w);
          case 'peek': ui.peek = !ui.peek; return render();
          case 'startHints': return startHints();
          case 'giveUp': return confirm('Give up and let the game reveal the closest word?') && commit(s => autoHint(s, 'giveUp'));
          case 'startGuess': return startGuess();
          case 'judgeNow': return toJudge();
          case 'judge': return judge();
          case 'toggleGuess': return toggleGuess(Number(d.i));
          case 'cpuHint': return cpuHint();
          case 'rules': return commit(s => { s.rulesOnTV = !s.rulesOnTV; });
          case 'downloadLog': return downloadLog();
          case 'toSetup': return commit(() => { S = { phase: 'setup' }; });
          case 'next': return nextTurn();
          case 'pause': return togglePause();
          case 'add30': return addTime(30);
        }
      });
      const hf = document.getElementById('hintForm');
      if (hf) {
        hf.onsubmit = e => { e.preventDefault(); submitHint(document.getElementById('hint').value); const i = document.getElementById('hint'); if (i) i.focus(); };
        document.getElementById('hint').focus();
      }
      // Guess rows: Enter saves the guess and moves to the next person; after the last, focus Confirm
      const rows = $app.querySelectorAll('form[data-guess]');
      rows.forEach(f => f.onsubmit = e => {
        e.preventDefault();
        ui.focusGuess = Number(f.dataset.k) + 1;
        setGuess(Number(f.dataset.guess), f.querySelector('input').value);
      });
      if (rows.length && ui.focusGuess > 0) {
        const next = $app.querySelector(`[data-ginput="${ui.focusGuess}"]`);
        if (next) next.focus(); else { const c = document.getElementById('confirmBtn'); if (c) c.focus(); }
      }
    }

    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.repeat) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON')) return;
      const b = document.querySelector('[data-primary]');
      if (b) { e.preventDefault(); b.click(); }
    });

    if (S && S.settings) { engine.setHitRank(S.settings.hitRank); engine.setCloseBar(S.settings.closeBar); engine.setSecondaryBonus(S.settings.secondaryBonus); }
    if (S && S.phase !== 'setup' && S.word) engine.profile(S.word);
    render(); publish();
  }

  /* ============================== TV ============================== */
  function initTV() {
    document.body.classList.add('tv');
    let P = null, audio = null, lastBeep = -1, lastPhase = null;
    try { P = JSON.parse(localStorage.getItem(KEY_PUB)); } catch (e) { }

    const recv = pub => { if (!pub || (P && pub.sent && P.sent && pub.sent <= P.sent)) return; /* same update can arrive 3 times */ const prev = P; P = pub; onChange(prev); render(); };
    if (chan) { chan.onmessage = ev => { if (ev.data && ev.data.phase) recv(ev.data); }; chan.postMessage('hello'); }
    window.addEventListener('message', ev => { if (ev.data && ev.data.hw) recv(ev.data.hw); });
    window.addEventListener('storage', ev => { if (ev.key === KEY_PUB && ev.newValue) recv(JSON.parse(ev.newValue)); });
    if (window.opener) try { window.opener.postMessage('hw-hello', '*'); } catch (e) { }

    function onChange(prev) {
      if (!prev || !P) return;
      if (P.hints && prev.hints && P.hints.length > prev.hints.length) sound(P.hints[P.hints.length - 1].auto ? 'alarm' : 'ding');
      else if (P.phase === 'hints' && P.attemptCount > (prev.attemptCount || 0)) sound('miss');
      if (P.phase !== prev.phase && P.phase === 'turnEnd') {
        sound('fanfare');
        const lr = P.lastResult || {};
        setTimeout(() => confetti(lr.type === 'guessed' ? ['#3ecf8e', '#ecebf2', '#e9b949'] : ['#e9b949', '#e5383b', '#ecebf2']), 900);
      }
      if (P.phase !== prev.phase && P.phase === 'gameOver' && !P.practice) { sound('fanfare'); confetti(['#e9b949', '#e5383b', '#3ecf8e', '#ecebf2'], 300); }
    }

    function sound(kind) {
      if (!audio) return;
      const t = audio.currentTime;
      const note = (f, start, dur, type = 'sine', vol = 0.2) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t + start); g.gain.exponentialRampToValueAtTime(0.001, t + start + dur);
        o.connect(g).connect(audio.destination); o.start(t + start); o.stop(t + start + dur);
      };
      if (kind === 'tick') note(880, 0, 0.12, 'square', 0.08);
      if (kind === 'miss') note(330, 0, 0.15, 'triangle', 0.12);
      if (kind === 'buzz') note(140, 0, 0.7, 'sawtooth', 0.2);
      if (kind === 'ding') { note(988, 0, 0.3); note(1319, 0.08, 0.4); }
      if (kind === 'alarm') { for (let i = 0; i < 4; i++) note(i % 2 ? 660 : 880, i * 0.15, 0.14, 'square', 0.12); }
      if (kind === 'fanfare') { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.12, 0.5, 'triangle', 0.2)); }
    }

    function left() { if (!P) return 0; return P.pausedLeft != null ? P.pausedLeft : Math.max(0, (P.endsAt || 0) - now()); }

    setInterval(() => {
      const el = document.getElementById('tvtimer');
      if (!P || !el) return;
      const ms = left();
      el.textContent = fmt(ms);
      el.classList.toggle('urgent', ms <= 10000 && P.pausedLeft == null);
      const sec = Math.ceil(ms / 1000);
      if (P.pausedLeft == null && P.endsAt && sec !== lastBeep) {
        if (sec <= 5 && sec > 0) sound('tick');
        if (sec === 0) sound('buzz');
        lastBeep = sec;
      }
    }, 100);

    function render() {
      const overlay = audio ? '' : `<button id="enable" class="enable">Click here once to enable sound &amp; full screen</button>`;
      if (!P || P.phase === 'setup' || !P.players) {
        $app.innerHTML = `${overlay}<div class="tv-idle"><div class="logo">HIDDEN<br>WORD</div><p>Waiting for the host to start a game…</p><p class="ver">${VERSION}</p></div>`;
        return bindTV();
      }
      const setterIdx = P.order[P.pos];
      const sp = P.players[setterIdx];
      const showTimer = P.phase === 'hints' || P.phase === 'guess';
      const ranked = P.players.map((_, i) => i).filter(i => !P.players[i].cpu).sort((a, b) => P.players[b].score - P.players[a].score);
      $app.innerHTML = `${overlay}
        <header class="tv-top">
          <div class="tv-round"><span class="ver">${VERSION}</span> ${P.practice ? '<span class="x2">PRACTICE</span>' : `ROUND ${P.round}`}${P.mult > 1 ? ' <span class="x2">×2</span>' : ''}${['ready', 'hints', 'hintsDone', 'guess', 'judge'].includes(P.phase) ? ` · STAGE ${P.stage}` : ''}</div>
          <div class="tv-setter">${P.phase === 'gameOver' ? 'FINAL RESULTS' : `SETTER: <b>${esc(sp.name)}</b>`}</div>
          <div class="tv-timer-wrap">${showTimer ? `<span id="tvtimer" class="tvtimer">${fmt(left())}</span>${P.pausedLeft != null ? '<span class="paused-tag">PAUSED</span>' : ''}` : ''}</div>
        </header>
        <main class="tv-main">
          <section class="tv-stage">${P.rulesOnTV && P.phase !== 'gameOver' ? rulesView() : stageView(sp)}</section>
          <aside class="tv-scores"><h2>SCORES</h2>
            <ol>${ranked.map(i => `<li class="${i === setterIdx && P.phase !== 'gameOver' ? 'is-setter' : ''}"><span>${esc(P.players[i].name)}</span><b>${P.players[i].score}</b></li>`).join('')}</ol>
          </aside>
        </main>`;
      bindTV();
      fitStage();
      countUp();
    }

    function hintsView() {
      return hitsView() + missesView();
    }

    function missesView() {
      if (!P.attempts || !P.attempts.length) return '';
      const list = P.attempts.slice().sort((a, b) => b.score - a.score);
      return `<div class="tv-hintgroup"><div class="grouplabel">MISSED TRIES (UNDER ${P.settings.threshold}%)</div>
        <div class="misses">${list.map(a => `<span class="${a.stage === P.stage && P.phase === 'hints' ? 'fresh' : ''}">${esc(a.word)} <b>${a.score.toFixed(1)}%</b></span>`).join('')}</div></div>`;
    }

    function hitsView() {
      if (!P.hints.length) return '';
      return `<div class="tv-hintgroup"><div class="grouplabel">HINTS</div>${P.hints.map((h, i) => `
        <div class="tv-hint ${i === P.hints.length - 1 && h.stage === P.stage ? 'closest' : ''} ${h.auto ? 'auto' : ''}">
          <span class="hw">${esc(h.word)}</span>
          <span class="bar"><span style="width:${h.score}%"></span></span>
          <span class="pct">${h.score.toFixed(1)}%</span>
          <span class="tag ${h.auto ? '' : 'gold'}">${h.auto ? 'AUTO' : 'STAGE ' + h.stage}</span></div>`).join('')}</div>`;
    }

    function attemptsView() {
      const n = P.attemptCount || 0, max = P.settings.maxAttempts;
      const dots = Array.from({ length: max }, (_, i) => `<span class="dot ${i < n ? 'used' : ''}"></span>`).join('');
      return `<div class="tv-attempts"><div class="eyebrow">STAGE ${P.stage} · ${esc(P.players[P.order[P.pos]].name)} IS HUNTING FOR A ${P.settings.threshold}% HINT</div>
        <div class="trycount">TRY <b>${Math.min(n + 1, max)}</b> / ${max}</div><div class="dots">${dots}</div></div>`;
    }

    // Animations play once per moment, even though the TV redraws on every update
    const played = new Set();
    function once(key) { if (played.has(key)) return false; played.add(key); return true; }

    // A card that flips over to show a word (and counts its score up)
    function flipCard(key, word, score, cls) {
      const anim = once(key);
      return `<div class="flipcard ${cls || ''} ${anim ? 'flip' : 'shown'}"><div class="fc-inner">
        <div class="fc-back"><span>?</span></div>
        <div class="fc-front"><span class="fw">${word}</span>${score != null ? `<span class="fs" ${anim ? `data-count="${score}"` : ''}>${score.toFixed(1)}%</span>` : ''}</div>
      </div></div>`;
    }
    function countUp() {
      document.querySelectorAll('[data-count]').forEach(el => {
        const to = Number(el.dataset.count), t0 = performance.now() + 700;
        el.removeAttribute('data-count'); el.textContent = '0.0%';
        (function step(t) { const k = Math.min(1, Math.max(0, (t - t0) / 900)); el.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(1) + '%'; if (k < 1) requestAnimationFrame(step); })(performance.now());
      });
    }

    // Guesses typed in at the reveal, with their scores
    function guessesView() {
      if (!P.guesses || !P.guesses.length) return '';
      return `<div class="tv-hintgroup"><div class="grouplabel">GUESSES</div>${P.guesses.map(g => `
        <div class="tv-hint guess ${g.correct ? 'right' : ''}">
          <span class="hw"><span class="who">${esc(g.name)}</span> ${g.word ? esc(g.word) : g.correct ? 'got it!' : '<i>no guess</i>'}</span>
          <span class="bar"><span style="width:${g.correct ? 100 : g.score || 0}%"></span></span>
          <span class="pct">${g.correct ? '✓' : g.score != null ? g.score.toFixed(1) + '%' : ''}</span>
          <span class="tag ${g.correct ? 'ok' : ''}">${g.correct ? 'CORRECT' : ''}</span></div>`).join('')}</div>`;
    }

    function recapView() {
      const r = P.recap;
      if (!r) return '';
      const card = (title, big, small) => `<div class="recap-card"><p class="eyebrow">${title}</p><div class="rbig">${big}</div><p>${small}</p></div>`;
      const names = x => x.names.map(esc).join(' & ');
      const cards = [
        r.sneakiest && card('SNEAKIEST HINT', `${esc(r.sneakiest.hint)} <span>${r.sneakiest.score.toFixed(1)}%</span>`, `${esc(r.sneakiest.setter)} hid <b>${esc(r.sneakiest.word)}</b> and nobody got it`),
        r.closestMiss && card('SO CLOSE', `${esc(r.closestMiss.word)} <span>${r.closestMiss.score.toFixed(1)}%</span>`, `${esc(r.closestMiss.setter)}'s near miss for <b>${esc(r.closestMiss.hidden)}</b>`),
        r.sharpest && card('SHARPEST GUESSER', names(r.sharpest), `${r.sharpest.n} correct ${r.sharpest.n === 1 ? 'guess' : 'guesses'}`),
        r.toughest && card('TOUGHEST SETTER', names(r.toughest), `survived ${r.toughest.n} ${r.toughest.n === 1 ? 'stage' : 'stages'}`),
        r.fastest && card('FASTEST HINT', `${esc(r.fastest.hint)}`, `${esc(r.fastest.setter)} hit 95% in ${r.fastest.tries} ${r.fastest.tries === 1 ? 'try' : 'tries'} for <b>${esc(r.fastest.word)}</b>`),
      ].filter(Boolean);
      return cards.length ? `<div class="recap">${cards.join('')}</div>` : '';
    }

    function rulesView() {
      const st = P.settings || {};
      const gp = (st.guessPoints || [1, 1, 1]), sp = (st.setterPoints || [1, 2, 3]);
      const pts = gp.every(x => x === gp[0]) ? `+${gp[0]}` : gp.map(x => '+' + x).join(' / ');
      return `<div class="rules"><p class="eyebrow">HOW TO PLAY</p><div class="big-msg">Hidden Word</div><ol>
        <li><b>Each round, everyone takes a turn as the setter</b> and secretly picks a word from their envelope.</li>
        <li><b>The setter types hints</b> until one scores <b>${st.threshold || 95}%+</b> similarity to their word, as judged by AI. That hint goes up here, and so does every miss with its score.</li>
        <li><b>${st.maxAttempts || 20} misses?</b> The game reveals the closest word instead, which usually gives it away.</li>
        <li><b>Everyone else secretly writes one guess</b> on paper, then all papers are revealed together.</li>
        <li><b>Right guess:</b> ${pts} and the turn ends. <b>Nobody right:</b> the setter scores ${sp.map(x => '+' + x).join(', then ')} and must find another 95% hint.</li>
        ${P.rounds > 1 && st.doubleRound2 !== false ? '<li><b>Round 2 doubles</b> every score.</li>' : ''}
      </ol></div>`;
    }

    function stageView(sp) {
      const lr = P.lastResult;
      switch (P.phase) {
        case 'pick': return `<div class="tv-center env-stage"><div class="env-tv">${envelopeArt(esc(sp.name) + "'s envelope", 'opening loop', 5)}</div>
            <p><b>${esc(sp.name)}</b> is choosing a hidden word…</p></div>`;
        case 'ready': return `${lr && lr.type === 'survived' ? `<div class="tv-banner good">Nobody got it! ${P.practice ? 'Here comes a closer hint' : `${esc(lr.name)} survives stage ${lr.stage} · +${lr.pts}`}</div>` : ''}
          ${P.stage === 1 && !P.hints.length ? `<div class="tv-center small-top"><div class="locked ${once('lock-' + P.round + '-' + P.pos) ? 'anim' : ''}"><div class="lcard">?</div><div class="lock">🔒</div></div>
            <p class="eyebrow">WORD LOCKED IN</p><div class="big-msg">${P.practice ? "Get ready for the computer's hint" : 'Get ready for hints'}</div></div>`
          : `<div class="tv-center small-top"><p class="eyebrow">STAGE ${P.stage} OF 3</p><div class="big-msg">${P.practice ? "Get ready for the computer's hint" : 'Get ready for hints'}</div></div>`}${P.hints.length ? hintsView() : ''}`;
        case 'hints': {
          return `${attemptsView()}${hintsView()}`;
        }
        case 'hintsDone': {
          const h = P.hints[P.hints.length - 1];
          const n = P.attemptCount;
          const why = P.practice ? "The computer's hint" : P.endReason === 'hit' ? `New hint, found in ${n} ${n === 1 ? 'try' : 'tries'}` :
            { attempts: 'Out of tries! The game reveals the closest word', time: 'Out of time! The game reveals the closest word', giveUp: 'The setter gave up! The game reveals the closest word' }[P.endReason];
          const fk = 'hint-' + P.round + '-' + P.pos + '-' + P.stage;
          return `<div class="tv-banner ${P.endReason === 'hit' ? 'gold' : 'bad'}">${why}</div>
            ${flipCard(fk, esc(h.word), h.score, h.auto ? 'bad' : 'gold')}${hintsView()}`;
        }
        case 'guess': return `<div class="tv-guess"><div class="big-msg pulse">WRITE YOUR GUESS</div><p>${P.practice ? 'Everyone' : `Everyone except ${esc(sp.name)}`} · on paper · in secret</p></div>${hintsView()}`;
        case 'judge': return `<div class="tv-guess"><div class="big-msg">PENS DOWN</div><p>Reveal your papers!</p></div>${guessesView()}${hintsView()}`;
        case 'turnEnd': return `<div class="tv-reveal">
            <p class="eyebrow">THE HIDDEN WORD WAS</p>
            ${flipCard('reveal-' + P.round + '-' + P.pos, esc(P.word), null, 'red big')}
            <div class="tv-banner ${lr.type === 'guessed' ? 'good' : 'gold'}">${lr.type === 'guessed'
              ? `${lr.names.map(esc).join(', ')} got it in stage ${lr.stage} · +${lr.pts}${lr.names.length > 1 ? ' each' : ''}`
              : P.practice ? 'Nobody got it: the computer wins this one' : `${esc(lr.name)} survived all 3 stages · +${lr.pts}`}</div>
            ${P.nearest ? `<p class="nearest">Closest words: ${P.nearest.map(esc).join(' · ')}</p>` : ''}
          </div>${hintsView()}`;
        case 'gameOver': {
          if (P.practice) return `<div class="tv-center"><p class="eyebrow">PRACTICE OVER</p><div class="big-msg">Ready for the real game?</div><p>Everyone gets an envelope of 5 words and takes turns as the setter.</p></div>`;
          const ranked = P.players.filter(p => !p.cpu).sort((a, b) => b.score - a.score);
          return `<div class="podium">${ranked.map((p, i) => `<div class="pod p${Math.min(i + 1, 4)}"><span class="place">${i + 1}</span><span class="pn">${esc(p.name)}</span><b>${p.score}</b></div>`).join('')}</div>${recapView()}`;
        }
      }
      return '';
    }

    // Shrink the left panel's text until everything fits, so no hint or miss is ever cut off.
    function fitStage() {
      const el = document.querySelector('.tv-stage');
      if (!el) return;
      let k = 1;
      el.style.fontSize = '';
      while (el.scrollHeight > el.clientHeight + 1 && k > 0.4) {
        k -= 0.05;
        el.style.fontSize = k + 'em';
      }
    }
    window.addEventListener('resize', fitStage);

    function bindTV() {
      const b = document.getElementById('enable');
      if (b) b.onclick = () => {
        try { audio = new (window.AudioContext || window.webkitAudioContext)(); sound('ding'); } catch (e) { audio = {}; }
        if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { });
        render();
      };
    }
    render();
  }

  /* ============================== utils ============================== */
  // A paper envelope drawn in CSS. state: 'sealed' | 'opening' | 'open'
  function envelopeArt(label, state, cards) {
    return `<div class="env ${state}">
      <div class="env-back"></div>
      ${Array.from({ length: cards || 0 }, (_, i) => `<div class="env-card" style="--i:${i}"></div>`).join('')}
      <div class="env-front"><span>${label}</span></div>
      <div class="env-flap"></div>
    </div>`;
  }

  // Confetti burst on a full-screen canvas
  function confetti(colors, n) {
    const c = document.createElement('canvas');
    c.className = 'confetti';
    c.width = innerWidth; c.height = innerHeight;
    document.body.appendChild(c);
    const g = c.getContext('2d'), P = [];
    for (let i = 0; i < (n || 180); i++) P.push({ x: innerWidth * (0.2 + Math.random() * 0.6), y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 18, vy: -8 - Math.random() * 14,
      r: 5 + Math.random() * 7, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4, col: colors[i % colors.length] });
    const t0 = performance.now();
    (function frame(t) {
      const dt = 1, age = t - t0;
      g.clearRect(0, 0, c.width, c.height);
      for (const p of P) {
        p.vy += 0.45 * dt; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = Math.max(0, 1 - age / 3200);
        g.fillStyle = p.col; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore();
      }
      if (age < 3200) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  function fmt(ms) { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  const HOWTO = `
    <ol>
      <li>Each round, every player takes one turn as the <b>setter</b>, in the shuffled order. Everyone else guesses.</li>
      <li>The setter picks a hidden word from their private envelope of 5 nouns. Unused words carry over to later rounds.</li>
      <li><b>Hint (each stage):</b> the setter types one-word hints on the laptop until one scores <b>95%+</b> similarity to the hidden word.
        Every miss is shown on the TV with its score too, so the trick is hitting 95% fast with a hint that's hard for people to crack.
        After <b>20</b> misses (or when time runs out) the game reveals the closest word to the hidden word instead, which usually gives it away.</li>
      <li><b>Guess:</b> everyone else secretly writes one guess on paper before the timer ends. Then the setter types each paper's guess into the laptop; right answers are marked automatically and every guess shows on the TV with its score.</li>
      <li>If anyone is right, they score 1 point and the turn ends. If nobody is right, the setter scores (1 / 2 / 3) and play moves to the next stage, where the setter must find another 95% hint.
        Surviving all three stages is worth 6 in total.</li>
      <li>Round 2 scores double. Highest score wins.</li>
    </ol>
    <p class="small">Scores are calibrated per hidden word: by default the 25 closest distinct common words score 95%+, plus direct synonyms (they don't use up a spot), 88% ≈ top 100, 65% ≈ top 1,000.</p>`;

  function hintTable(hints) {
    if (!hints.length) return '';
    return `<table class="hints">${hints.map(h => `<tr><td>${h.stage ? 'S' + h.stage : ''}</td><td>${esc(h.word)}</td><td class="num">${h.score.toFixed(1)}%</td></tr>`).join('')}</table>`;
  }

  document.getElementById('loading').remove();
  if (IS_TV) initTV(); else initHost();
})();
