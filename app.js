/* Hidden Word — party edition.
 * index.html          → host / setter view (laptop)
 * index.html?view=tv  → public display (TV). Never receives the hidden word until it's revealed.
 * Windows sync via BroadcastChannel + postMessage + localStorage (works from file:// and https). */
(function () {
  'use strict';
  const VERSION = 'v11';  // bump with the ?v= numbers in index.html on every release
  const IS_TV = new URLSearchParams(location.search).get('view') === 'tv';
  const KEY_STATE = 'hw-state-v1', KEY_PUB = 'hw-public-v1';
  const $app = document.getElementById('app');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  let chan = null;
  try { chan = new BroadcastChannel('hidden-word'); } catch (e) { /* older browsers */ }

  const DEFAULTS = {
    rounds: 2, maxAttempts: 20, hintSeconds: 180, guessSeconds: 75, threshold: 95, hitRank: 25, showAttempts: true, autoGuess: true,
    guessPoints: [1, 1, 1], setterPoints: [1, 2, 3], doubleRound2: true,
  };


  /* ============================== HOST ============================== */
  function initHost() {
    document.body.classList.add('host');
    const engine = new HW.Engine(window.HW_DATA, window.HW_SYN);
    let S = load();
    let history = [];
    let tvWin = null;
    let ui = { peek: false, envelopeOpen: false, msg: '', msgKind: '', checked: {}, checkMsg: '' };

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
      if (S && S.settings) engine.setHitRank(S.settings.hitRank);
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
        phase: S.phase, players: S.players.map(p => ({ name: p.name, score: p.score })),
        order: S.order, pos: S.pos, round: S.round, rounds: S.settings.rounds, stage: S.stage,
        hints: S.hints, attemptCount: (S.attempts || []).filter(a => a.stage === S.stage).length,
        attempts: (S.settings.showAttempts !== false) ? (S.attempts || []).filter(a => !S.hints.some(h => h.word === a.word)) : null,
        endReason: S.endReason, endsAt: S.endsAt, pausedLeft: S.pausedLeft,
        lastResult: S.lastResult, mult: mult(), settings: S.settings,
        word: revealed ? S.word : null, nearest: revealed ? S.nearest : null, sent: now(),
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
      engine.setHitRank(settings.hitRank);
      const pool = shuffle(engine.nouns.slice());
      commit(() => {
        S = {
          settings, players: names.map(n => ({ name: n, score: 0, envelope: pool.splice(0, 5), used: [] })),
          order: shuffle(names.map((_, i) => i)), pos: 0, round: 1, stage: 1, phase: 'pick',
          word: null, hints: [], attempts: [], endReason: null, endsAt: null, pausedLeft: null,
          lastResult: null, nearest: null,
        };
      });
      // commit() pushed the pre-game state; keep undo from wiping a fresh game into nothing
      ui = { ...ui, peek: false, envelopeOpen: false, msg: '' };
    }

    function chooseWord(w) {
      commit(s => {
        s.word = w; setter().used.push(w); s.phase = 'ready'; s.stage = 1; s.hints = []; s.attempts = [];
        s.lastResult = null;
      });
      engine.profile(w);
      ui.envelopeOpen = false; ui.peek = false;
    }

    function startHints() {
      commit(s => { s.phase = 'hints'; s.endsAt = now() + s.settings.hintSeconds * 1000; s.pausedLeft = null; s.endReason = null; });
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
          ui.msg = `“${w}” scored ${score}%. Needs ${s.settings.threshold}%. Keep trying.`; ui.msgKind = '';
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

    function startGuess() { commit(s => { s.autoGuessAt = null; s.phase = 'guess'; s.endsAt = now() + s.settings.guessSeconds * 1000; s.pausedLeft = null; }); ui.checked = {}; ui.checkMsg = ''; }
    function toJudge() { commit(s => { s.phase = 'judge'; s.endsAt = null; s.pausedLeft = null; }); }

    function judge() {
      const winners = Object.keys(ui.checked).filter(k => ui.checked[k]).map(Number);
      commit(s => {
        const m = mult(), st = s.stage;
        if (winners.length) {
          const pts = s.settings.guessPoints[st - 1] * m;
          winners.forEach(i => s.players[i].score += pts);
          s.lastResult = { type: 'guessed', names: winners.map(i => s.players[i].name), pts, stage: st };
          finishTurn(s);
        } else {
          const pts = s.settings.setterPoints[st - 1] * m;
          setter().score += pts;
          s.lastResult = { type: 'survived', name: setter().name, pts, stage: st };
          if (st < 3) { s.stage = st + 1; s.phase = 'ready'; }
          else finishTurn(s);
        }
      });
      ui.checked = {};
    }

    function finishTurn(s) {
      s.phase = 'turnEnd'; s.nearest = engine.nearest(s.word, 8); s.endsAt = null;
    }

    function nextTurn() {
      commit(s => {
        s.pos++;
        if (s.pos >= s.order.length) { s.pos = 0; s.round++; }
        s.word = null; s.hints = []; s.attempts = []; s.stage = 1; s.lastResult = null; s.nearest = null; s.endReason = null;
        s.phase = s.round > s.settings.rounds ? 'gameOver' : 'pick';
        if (s.phase === 'gameOver') s.round = s.settings.rounds;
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
          <div class="status">Round ${S.round}/${S.settings.rounds}${mult() > 1 ? ' <span class="x2">×2</span>' : ''}${inTurn ? ` · Stage ${S.stage}/3` : ''} · Setter <b class="accent">${esc(sp.name)}</b></div>
          <div class="tools">
            ${timed ? `<span id="timer" class="timer ${S.pausedLeft != null ? 'paused' : ''}">${fmt(timeLeft())}</span>
              <button data-act="pause" title="Pause / resume">${S.pausedLeft != null ? '▶' : '❚❚'}</button><button data-act="add30">+30s</button><span class="sep"></span>` : ''}
            <button data-act="scores" class="${ui.showScores ? 'on' : ''}">Scores</button>
            <button data-act="tv">TV window</button>
            <button data-act="undo" ${history.length ? '' : 'disabled'}>Undo</button>
            <button data-act="reset" class="danger">End</button>
          </div>
        </header>
        ${ui.showScores ? `<div class="drawer"><ol class="scorelist">${S.order.map(i => {
          const p = S.players[i];
          return `<li class="${i === S.order[S.pos] ? 'is-setter' : ''}"><span>${esc(p.name)}</span>
            <span class="adj"><button data-act="adj" data-i="${i}" data-d="-1">−</button><b>${p.score}</b><button data-act="adj" data-i="${i}" data-d="1">+</button></span></li>`;
        }).join('')}</ol><p class="small">In setter order. Use ± to fix mistakes.</p></div>` : ''}
        <main class="hostsolo"><section class="panel">${phasePanel()}</section></main>`;
      bind();
    }

    function wordBox() {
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
          if (!ui.envelopeOpen) return `
            <h2>Pass the laptop to <span class="accent">${esc(sp.name)}</span></h2>
            <p>Only ${esc(sp.name)} should look at this screen from here on.</p>
            <button class="big primary" data-act="openEnv" data-primary>I'm ${esc(sp.name)}, open my envelope ${enterKey}</button>`;
          const left = sp.envelope.filter(w => !sp.used.includes(w));
          return `<h2>${esc(sp.name)}, pick your hidden word</h2>
            <p>Your envelope${S.round > 1 ? ' (words you already used are gone)' : ''}:</p>
            <div class="envelope">${left.map(w => `<button class="big" data-act="choose" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>
            <p class="small">Words you don't pick now stay in your envelope for later rounds.</p>`;
        }
        case 'ready': {
          const lr = S.lastResult;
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
          return `<h2>Guessing: everyone else writes on paper</h2>
            <button class="big" data-act="judgeNow" data-primary>Everyone's done ${enterKey}</button>
            ${triesView()}`;
        case 'judge': {
          const guessers = S.order.filter(i => i !== S.order[S.pos]);
          return `${wordBox()}<h2>Reveal the papers. Who wrote the hidden word?</h2>
            <div class="checks">${guessers.map(i => `<label class="check"><input type="checkbox" data-chk="${i}" ${ui.checked[i] ? 'checked' : ''}> ${esc(S.players[i].name)}</label>`).join('')}</div>
            <form id="checkForm" class="hintform" autocomplete="off"><input id="checkIn" placeholder="Not sure? Type a guess to check it" autocapitalize="off" spellcheck="false"><button>Check</button></form>
            <div class="msg">${ui.checkMsg}</div>
            <p class="small">Correct guess this stage: +${S.settings.guessPoints[S.stage - 1] * mult()} each. If nobody gets it, ${esc(sp.name)} gets +${S.settings.setterPoints[S.stage - 1] * mult()}${S.stage < 3 ? ' and you go to stage ' + (S.stage + 1) : ''}.</p>
            <button class="big primary" data-act="judge" data-primary>Confirm ${enterKey}</button>`;
        }
        case 'turnEnd': {
          const lr = S.lastResult;
          const isLast = S.pos + 1 >= S.order.length && S.round >= S.settings.rounds;
          const next = S.pos + 1 < S.order.length ? S.players[S.order[S.pos + 1]].name : S.players[S.order[0]].name;
          return `<h2>The word was <span class="accent">${esc(S.word)}</span></h2>
            <p>${lr.type === 'guessed' ? `${lr.names.map(esc).join(', ')} got it in stage ${lr.stage} (+${lr.pts} each).` : `${esc(lr.name)} survived all 3 stages!`}</p>
            <button class="big primary" data-act="next" data-primary>${isLast ? 'Show final results' : `Next turn: ${esc(next)}${S.pos + 1 >= S.order.length ? ` (round ${S.round + 1})` : ''}`} ${enterKey}</button>`;
        }
        case 'gameOver': {
          const ranked = S.players.slice().sort((a, b) => b.score - a.score);
          return `<h2>Game over!</h2><ol class="final">${ranked.map(p => `<li>${esc(p.name)} <b>${p.score}</b></li>`).join('')}</ol>
            <button class="big primary" data-act="rematch">Rematch (same players)</button> <button data-act="reset">New game</button>`;
        }
      }
      return '';
    }

    function renderSetup() {
      const saved = (() => { try { return JSON.parse(localStorage.getItem('hw-setup')) || {}; } catch (e) { return {}; } })();
      const st = { ...DEFAULTS, ...(saved.v === 5 ? saved.settings : {}) };
      $app.innerHTML = `
        <main class="setup">
          <h1>Hidden Word <span class="ver">${VERSION}</span></h1>
          <p class="lead">A party version of the word-hiding game. This laptop is the setter's screen. Open the TV window and drag it to the TV.</p>
          <button data-act="tv" class="primary-outline">Open TV window</button>
          <form id="setupForm">
            <h3>Players (2–10, one per line)</h3>
            <textarea id="names" rows="7" placeholder="Alex&#10;Sam&#10;Jordan">${esc((saved.names || []).join('\n'))}</textarea>
            <h3>Settings</h3>
            <div class="grid">
              <label>Rounds <input type="number" id="rounds" min="1" max="4" value="${st.rounds}"></label>
              <label>Tries per stage before auto hint <input type="number" id="maxAttempts" min="1" max="100" value="${st.maxAttempts}"></label>
              <label>Hint time (sec) <input type="number" id="hintSeconds" min="15" max="900" value="${st.hintSeconds}"></label>
              <label>Guess time (sec) <input type="number" id="guessSeconds" min="10" max="600" value="${st.guessSeconds}"></label>
              <label>Score a hint must hit (%) <input type="number" id="threshold" min="50" max="100" value="${st.threshold}"></label>
              <label>Words that reach 95% (synonyms and plurals don't count) <input type="number" id="hitRank" min="2" max="50" value="${st.hitRank}"></label>
              <label class="row"><input type="checkbox" id="showAttempts" ${st.showAttempts ? 'checked' : ''}> Show missed tries on the TV</label>
              <label class="row"><input type="checkbox" id="autoGuess" ${st.autoGuess ? 'checked' : ''}> Start guessing automatically after the hint</label>
              <label>Guesser points, stages 1/2/3 <input id="guessPoints" value="${st.guessPoints.join('/')}"></label>
              <label>Setter points, stages 1/2/3 <input id="setterPoints" value="${st.setterPoints.join('/')}"></label>
              <label class="row"><input type="checkbox" id="doubleRound2" ${st.doubleRound2 ? 'checked' : ''}> Double points after round 1</label>
            </div>
            <div class="msg bad" id="setupMsg"></div>
            <button class="big primary">Start game</button>
          </form>
          <details class="howto"><summary>How to play</summary>${HOWTO}</details>
          <details class="howto"><summary>Try the scorer</summary>
            <form id="tryForm" class="hintform" autocomplete="off"><input id="tryA" placeholder="hidden word"><input id="tryB" placeholder="hint"><button>Score</button></form>
            <div class="msg" id="tryMsg"></div>
          </details>
        </main>`;
      bind();
      document.getElementById('setupForm').onsubmit = e => {
        e.preventDefault();
        const names = document.getElementById('names').value.split('\n').map(s => s.trim()).filter(Boolean);
        const m = document.getElementById('setupMsg');
        if (names.length < 2 || names.length > 10) { m.textContent = 'Enter 2 to 10 players.'; return; }
        if (new Set(names.map(n => n.toLowerCase())).size !== names.length) { m.textContent = 'Player names must be unique.'; return; }
        const num = id => Number(document.getElementById(id).value);
        const pts = id => { const a = document.getElementById(id).value.split(/[\/,\s]+/).map(Number).filter(n => !isNaN(n)); return a.length === 3 ? a : null; };
        const settings = {
          rounds: num('rounds'), maxAttempts: num('maxAttempts'), hintSeconds: num('hintSeconds'), guessSeconds: num('guessSeconds'),
          threshold: num('threshold'), hitRank: num('hitRank'), showAttempts: document.getElementById('showAttempts').checked, autoGuess: document.getElementById('autoGuess').checked,
          guessPoints: pts('guessPoints'), setterPoints: pts('setterPoints'),
          doubleRound2: document.getElementById('doubleRound2').checked,
        };
        if (!settings.guessPoints || !settings.setterPoints) { m.textContent = 'Points need three numbers, like 1/2/3.'; return; }
        localStorage.setItem('hw-setup', JSON.stringify({ v: 5, names, settings }));
        startGame(names, settings);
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
          case 'next': return nextTurn();
          case 'pause': return togglePause();
          case 'add30': return addTime(30);
        }
      });
      $app.querySelectorAll('[data-chk]').forEach(c => c.onchange = () => { ui.checked[c.dataset.chk] = c.checked; });
      const hf = document.getElementById('hintForm');
      if (hf) {
        hf.onsubmit = e => { e.preventDefault(); submitHint(document.getElementById('hint').value); const i = document.getElementById('hint'); if (i) i.focus(); };
        document.getElementById('hint').focus();
      }
      const cf = document.getElementById('checkForm');
      if (cf) cf.onsubmit = e => {
        e.preventDefault();
        const g = HW.normalize(document.getElementById('checkIn').value);
        if (!g) return;
        if (HW.formClash(S.word, g) && (g === S.word || g.length - S.word.length <= 3)) ui.checkMsg = `<span class="good">“${esc(g)}” counts as correct (same word or plural).</span>`;
        else if (engine.has(g)) ui.checkMsg = `“${esc(g)}” is not the word (${engine.score(S.word, g)}% similar).`;
        else ui.checkMsg = `“${esc(g)}” is not the word.`;
        render();
      };
    }

    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.repeat) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON')) return;
      const b = document.querySelector('[data-primary]');
      if (b) { e.preventDefault(); b.click(); }
    });

    if (S && S.settings) engine.setHitRank(S.settings.hitRank);
    if (S && S.phase !== 'setup' && S.word) engine.profile(S.word);
    render(); publish();
  }

  /* ============================== TV ============================== */
  function initTV() {
    document.body.classList.add('tv');
    let P = null, audio = null, lastBeep = -1, lastPhase = null;
    try { P = JSON.parse(localStorage.getItem(KEY_PUB)); } catch (e) { }

    const recv = pub => { if (!pub || (P && pub.sent && P.sent && pub.sent < P.sent)) return; const prev = P; P = pub; onChange(prev); render(); };
    if (chan) { chan.onmessage = ev => { if (ev.data && ev.data.phase) recv(ev.data); }; chan.postMessage('hello'); }
    window.addEventListener('message', ev => { if (ev.data && ev.data.hw) recv(ev.data.hw); });
    window.addEventListener('storage', ev => { if (ev.key === KEY_PUB && ev.newValue) recv(JSON.parse(ev.newValue)); });
    if (window.opener) try { window.opener.postMessage('hw-hello', '*'); } catch (e) { }

    function onChange(prev) {
      if (!prev || !P) return;
      if (P.hints && prev.hints && P.hints.length > prev.hints.length) sound(P.hints[P.hints.length - 1].auto ? 'alarm' : 'ding');
      else if (P.phase === 'hints' && P.attemptCount > (prev.attemptCount || 0)) sound('miss');
      if (P.phase !== prev.phase && P.phase === 'turnEnd') sound('fanfare');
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
      const ranked = P.order.slice().sort((a, b) => P.players[b].score - P.players[a].score);
      $app.innerHTML = `${overlay}
        <header class="tv-top">
          <div class="tv-round"><span class="ver">${VERSION}</span> ROUND ${P.round}${P.mult > 1 ? ' <span class="x2">×2</span>' : ''}${['ready', 'hints', 'hintsDone', 'guess', 'judge'].includes(P.phase) ? ` · STAGE ${P.stage}` : ''}</div>
          <div class="tv-setter">${P.phase === 'gameOver' ? 'FINAL RESULTS' : `SETTER: <b>${esc(sp.name)}</b>`}</div>
          <div class="tv-timer-wrap">${showTimer ? `<span id="tvtimer" class="tvtimer">${fmt(left())}</span>${P.pausedLeft != null ? '<span class="paused-tag">PAUSED</span>' : ''}` : ''}</div>
        </header>
        <main class="tv-main">
          <section class="tv-stage">${stageView(sp)}</section>
          <aside class="tv-scores"><h2>SCORES</h2>
            <ol>${ranked.map(i => `<li class="${i === setterIdx && P.phase !== 'gameOver' ? 'is-setter' : ''}"><span>${esc(P.players[i].name)}</span><b>${P.players[i].score}</b></li>`).join('')}</ol>
          </aside>
        </main>`;
      bindTV();
      fitStage();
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

    function stageView(sp) {
      const lr = P.lastResult;
      switch (P.phase) {
        case 'pick': return `<div class="tv-center"><div class="big-msg">${esc(sp.name)}</div><p>is choosing a hidden word…</p></div>`;
        case 'ready': return `${lr && lr.type === 'survived' ? `<div class="tv-banner good">Nobody got it! ${esc(lr.name)} survives stage ${lr.stage} · +${lr.pts}</div>` : ''}
          <div class="tv-center small-top"><p class="eyebrow">STAGE ${P.stage} OF 3</p><div class="big-msg">Get ready for hints</div></div>${P.hints.length ? hintsView() : ''}`;
        case 'hints': {
          return `${attemptsView()}${hintsView()}`;
        }
        case 'hintsDone': {
          const h = P.hints[P.hints.length - 1];
          const n = P.attemptCount;
          const why = P.endReason === 'hit' ? `New hint, found in ${n} ${n === 1 ? 'try' : 'tries'}` :
            { attempts: 'Out of tries! The game reveals the closest word', time: 'Out of time! The game reveals the closest word', giveUp: 'The setter gave up! The game reveals the closest word' }[P.endReason];
          return `<div class="tv-banner ${P.endReason === 'hit' ? 'gold' : 'bad'}">${why}</div>
            <div class="newhint">${esc(h.word)}</div>${hintsView()}`;
        }
        case 'guess': return `<div class="tv-guess"><div class="big-msg pulse">WRITE YOUR GUESS</div><p>Everyone except ${esc(sp.name)} · on paper · in secret</p></div>${hintsView()}`;
        case 'judge': return `<div class="tv-guess"><div class="big-msg">PENS DOWN</div><p>Reveal your papers!</p></div>${hintsView()}`;
        case 'turnEnd': return `<div class="tv-reveal">
            <p class="eyebrow">THE HIDDEN WORD WAS</p>
            <div class="reveal-word">${esc(P.word)}</div>
            <div class="tv-banner ${lr.type === 'guessed' ? 'good' : 'gold'}">${lr.type === 'guessed'
              ? `${lr.names.map(esc).join(', ')} got it in stage ${lr.stage} · +${lr.pts}${lr.names.length > 1 ? ' each' : ''}`
              : `${esc(lr.name)} survived all 3 stages · +${lr.pts}`}</div>
            ${P.nearest ? `<p class="nearest">Closest words: ${P.nearest.map(esc).join(' · ')}</p>` : ''}
          </div>${hintsView()}`;
        case 'gameOver': {
          const ranked = P.players.slice().sort((a, b) => b.score - a.score);
          return `<div class="podium">${ranked.map((p, i) => `<div class="pod p${Math.min(i + 1, 4)}"><span class="place">${i + 1}</span><span class="pn">${esc(p.name)}</span><b>${p.score}</b></div>`).join('')}</div>`;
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
  function fmt(ms) { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  const HOWTO = `
    <ol>
      <li>Each round, every player takes one turn as the <b>setter</b>, in the shuffled order. Everyone else guesses.</li>
      <li>The setter picks a hidden word from their private envelope of 5 nouns. Unused words carry over to later rounds.</li>
      <li><b>Hint (each stage):</b> the setter types one-word hints on the laptop until one scores <b>95%+</b> similarity to the hidden word.
        Every miss is shown on the TV with its score too, so the trick is hitting 95% fast with a hint that's hard for people to crack.
        After <b>20</b> misses (or when time runs out) the game reveals the closest word to the hidden word instead, which usually gives it away.</li>
      <li><b>Guess:</b> everyone else secretly writes one guess on paper before the timer ends, then all papers are revealed together.</li>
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
