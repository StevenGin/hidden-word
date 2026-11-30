// Similarity engine: word-vector cosine similarity, rescaled per hidden word by neighbor rank
// so scores mean the same thing for every word:
//   99.5 = the single nearest word, 95 = the Kth nearest (K = hitRank, default 10),
//   88 = top 100, 65 = top 1,000, 30 = top 10,000.
// Hybrid: a hint ALSO scores 95+ if its raw closeness clears closeBar (see score()), so words with
// tightly packed neighbors let a few more hints through.
// Ranks are counted among distinct, non-synonym common words:
//   - plurals share a slot with their singular (kitten/kittens count once)
//   - confirmed synonyms of the hidden word (synonyms.js) don't take a slot, but still score high
//   - words blocked as hints (plurals or compounds of the hidden word) don't take a slot
//   - names, fragments and typos (lexicon.js HW_REAL) don't take a slot; they can still be typed
// So K distinct words, plus any synonyms, clear the 95% bar.
(function (root) {
  const SCORES = [99.5, 95, 88, 65, 30];
  const NOT_PLURAL = new Set(['series', 'species', 'news', 'physics', 'mathematics', 'politics', 'economics', 'athletics', 'gymnastics', 'electronics', 'graphics', 'measles', 'diabetes', 'herpes', 'goes', 'does', 'yes']);

  function Engine(data, synonyms, real) {
    this.dim = data.dim;
    this.words = data.words.split('|');
    this.nouns = data.nouns;
    this.syn = synonyms || {};
    this.real = real || null; // '1'/'0' per common word: real dictionary word?
    this.index = new Map(this.words.map((w, i) => [w, i]));
    const bin = (typeof atob === 'function')
      ? atob(data.vecs)
      : Buffer.from(data.vecs, 'base64').toString('binary');
    const v = new Int8Array(bin.length);
    for (let i = 0; i < bin.length; i++) v[i] = (bin.charCodeAt(i) << 24) >> 24;
    this.vecs = v;
    this.s2 = data.scale * data.scale;
    this.cache = new Map();
    this.hitRank = 50;
    // Closeness bar: a hint also passes 95% if its raw similarity is at least this high, even
    // beyond the top N. Helps words with tightly packed neighbors (tomato, garlic, piano).
    this.closeBar = 0.5;
    // Double-meaning words: anchor words per meaning, dominant meaning first (lexicon.js HW_MEANINGS).
    // Each weaker meaning gets its own allowance: a hint leaning toward it also passes if it is among
    // the closest secondaryRank words that lean that way. So both meanings are playable, by a fixed amount.
    this.meanings = {};
    this.secondaryRank = 20;
    // Ranks are counted among the most common words only, so rare words and misspellings
    // can still be used as hints but don't crowd out normal words at the top.
    this.ref = Math.min(data.ref || 50000, this.words.length);
    // Singular form of each common word (kittens -> kitten), so plurals share a rank slot.
    this.lemma = new Int32Array(this.ref);
    for (let i = 0; i < this.ref; i++) this.lemma[i] = this.baseIndex(this.words[i], i);
  }

  Engine.prototype.baseIndex = function (w, self) {
    const tries = [];
    if (/(ss|us|is|ws)$/.test(w) || NOT_PLURAL.has(w)) return self; // glass, bus, crisis, news
    if (w.endsWith('ies')) tries.push(w.slice(0, -3) + 'y');               // cities -> city
    if (w.endsWith('s')) tries.push(w.slice(0, -1)); // cafes -> cafe
    if (w.endsWith('es')) tries.push(w.slice(0, -2));                      // boxes -> box
    for (const b of tries) { const j = b.length >= 3 ? this.index.get(b) : undefined; if (j !== undefined && j !== self) return j; }
    return self;
  };

  Engine.prototype.setHitRank = function (k) {
    k = Math.max(2, Math.min(200, Math.round(k) || 50));
    if (k !== this.hitRank) { this.hitRank = k; this.cache.clear(); }
  };

  Engine.prototype.setCloseBar = function (c) {
    c = Number(c); if (!(c > 0 && c < 1)) c = 0.5;
    this.closeBar = c;
  };

  Engine.prototype.setMeanings = function (m) { this.meanings = m || {}; this.centroids = {}; };
  Engine.prototype.setSecondaryRank = function (k) {
    k = Math.round(Number(k)); k = k >= 0 && k <= 100 ? k : 20;
    if (k !== this.secondaryRank) { this.secondaryRank = k; this.cache.clear(); }
  };

  // Unit-length average of a meaning's anchor vectors
  Engine.prototype.centroid = function (anchors) {
    const d = this.dim, v = new Float64Array(d);
    for (const a of anchors) {
      const i = this.index.get(a); if (i === undefined) continue;
      for (let k = 0; k < d; k++) v[k] += this.vecs[i * d + k];
    }
    let n = 0; for (let k = 0; k < d; k++) n += v[k] * v[k];
    n = Math.sqrt(n) || 1; for (let k = 0; k < d; k++) v[k] /= n;
    return v;
  };

  // Which meaning (0 = dominant) a hint leans toward, or -1 if the word has no stored meanings
  Engine.prototype.meaningOf = function (target, word) {
    const i = this.index.get(word); if (i === undefined) return -1;
    return this.meaningIdx(target, i);
  };
  Engine.prototype.meaningIdx = function (target, i) {
    const m = this.meanings[target]; if (!m) return -1;
    const C = this.centroids[target] || (this.centroids[target] = m.map(a => this.centroid(a)));
    const d = this.dim; let best = -1, bc = -2;
    C.forEach((c, j) => { let s = 0; for (let k = 0; k < d; k++) s += c[k] * this.vecs[i * d + k]; if (s > bc) { bc = s; best = j; } });
    return best;
  };

  Engine.prototype.has = function (w) { return this.index.has(normalize(w)); };
  Engine.prototype.synonyms = function (target) { return this.syn[normalize(target)] || []; };
  Engine.prototype.isSynonym = function (target, w) { return this.synonyms(target).includes(normalize(w)); };

  Engine.prototype.cos = function (a, b) {
    const d = this.dim, v = this.vecs;
    let s = 0, ia = a * d, ib = b * d;
    for (let k = 0; k < d; k++) s += v[ia + k] * v[ib + k];
    return s / this.s2;
  };

  // Precompute per-target calibration anchors (cosine at each rank)
  Engine.prototype.profile = function (target) {
    target = normalize(target);
    if (this.cache.has(target)) return this.cache.get(target);
    const t = this.index.get(target);
    if (t === undefined) throw new Error('Unknown word: ' + target);
    const n = this.ref, c = new Float64Array(n), ord = [];
    for (let i = 0; i < n; i++) { c[i] = this.cos(t, i); if (i !== t) ord.push(i); }
    ord.sort((x, y) => c[y] - c[x]);
    const syn = new Set(this.synonyms(target));
    const seenNear = new Set(), seenRank = new Set();
    const sorted = [], near = [];
    for (const i of ord) {
      const w = this.words[i], key = this.lemma[i];
      if (this.real && this.real[i] === '0') continue; // name, fragment or typo: takes no slot
      if (formClash(target, w)) continue;          // blocked as a hint: takes no slot
      if (!seenNear.has(key)) { seenNear.add(key); near.push(i); }
      if (syn.has(w) || syn.has(this.words[key])) continue; // synonym: scores high, takes no slot
      if (seenRank.has(key)) continue;             // plural of a word already counted
      seenRank.add(key); sorted.push(c[i]);
    }
    const RANKS = [1, this.hitRank, Math.max(100, this.hitRank * 4), 1000, 10000];
    const anchors = RANKS.map(r => sorted[Math.min(r, sorted.length) - 1]);
    // Closeness can only pass words within twice the top-N, so it can't open up a whole category
    const closeCap = sorted[Math.min(this.hitRank * 2, sorted.length) - 1];
    // Per weaker meaning: closeness at rank 1, K and 4K among the counted words leaning that way
    const mAnchors = [];
    const M = this.meanings[target], K = this.secondaryRank;
    if (M && K > 0) {
      const lists = M.map(() => []), seen = new Set();
      for (const i of ord) {
        if (lists.every((l, j) => j === 0 || l.length >= 4 * K)) break;
        const w = this.words[i], key = this.lemma[i];
        if ((this.real && this.real[i] === '0') || formClash(target, w) || syn.has(w) || syn.has(this.words[key]) || seen.has(key)) continue;
        seen.add(key);
        const j = this.meaningIdx(target, i);
        if (j > 0 && lists[j].length < 4 * K) lists[j].push(c[i]);
      }
      lists.forEach((l, j) => { if (j > 0 && l.length >= 2) mAnchors[j] = [l[0], l[Math.min(K, l.length) - 1], l[l.length - 1]]; });
    }
    const p = { t, anchors, min: sorted[sorted.length - 1], sorted, near, closeCap, mAnchors };
    this.cache.set(target, p);
    return p;
  };

  // Similarity percentage (0–100, one decimal) of word to target
  Engine.prototype.score = function (target, word) {
    target = normalize(target); word = normalize(word);
    if (target === word) return 100;
    const p = this.profile(target), i = this.index.get(word);
    if (i === undefined) return null;
    const c = this.cos(p.t, i), a = p.anchors;
    let s;
    if (c >= a[0]) s = SCORES[0] + 0.4 * (c - a[0]) / Math.max(1e-6, 1 - a[0]);
    else {
      s = null;
      for (let k = 1; k < a.length; k++) {
        if (c >= a[k]) {
          s = SCORES[k] + (SCORES[k - 1] - SCORES[k]) * (c - a[k]) / Math.max(1e-6, a[k - 1] - a[k]);
          break;
        }
      }
      if (s === null) s = SCORES[SCORES.length - 1] * Math.max(0, (c - p.min) / Math.max(1e-6, a[a.length - 1] - p.min));
    }
    // Closeness-based score: 95 at the bar, rising to 99.4 at bar + 0.25. Just below the bar it
    // tapers off quickly (to 90 at bar - 0.05) and has no effect further down.
    const b = this.closeBar;
    let abs = c >= b ? Math.min(99.4, 95 + 4.4 * (c - b) / 0.25) : c >= b - 0.05 ? 95 - 100 * (b - c) : 0;
    if (c < p.closeCap) abs = Math.min(abs, 94.9);
    s = Math.max(s, abs);
    // Weaker meaning of a double-meaning word: scored against that meaning's own closest words
    const j = p.mAnchors.length ? this.meaningIdx(target, i) : -1;
    const ma = j > 0 && p.mAnchors[j];
    if (ma && c >= ma[2]) {
      const s2 = c >= ma[1] ? Math.min(99.4, 95 + 4.5 * (c - ma[1]) / Math.max(1e-6, ma[0] - ma[1]))
                            : 88 + 7 * (c - ma[2]) / Math.max(1e-6, ma[1] - ma[2]);
      s = Math.max(s, s2);
    }
    return Math.round(Math.min(99.9, Math.max(0, s)) * 10) / 10;
  };

  // Rank of word among target's counted neighbors (1 = nearest). A synonym or plural reports
  // the rank it would have if it were counted.
  Engine.prototype.rank = function (target, word) {
    const p = this.profile(target), i = this.index.get(normalize(word));
    if (i === undefined) return null;
    const c = this.cos(p.t, i);
    let lo = 0, hi = p.sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (p.sorted[m] > c) lo = m + 1; else hi = m; }
    return lo + 1;
  };

  // Nearest distinct common words, synonyms included (for the auto hint and the end-of-turn reveal)
  Engine.prototype.nearest = function (target, k, exclude) {
    const p = this.profile(target), res = [];
    for (const i of p.near) {
      const w = this.words[i];
      if (exclude && exclude(w)) continue;
      res.push(w);
      if (res.length >= k) break;
    }
    return res;
  };

  function normalize(w) { return String(w || '').trim().toLowerCase(); }

  // Is the hint too close in form to the hidden word (same word, plural, contains it)?
  function formClash(target, hint) {
    target = normalize(target); hint = normalize(hint);
    if (hint === target) return true;
    const forms = [target + 's', target + 'es', target.replace(/y$/, 'ies'), target.replace(/(s|es)$/, '')];
    if (forms.includes(hint)) return true;
    // Short hidden words: block compounds (catnip, wildcat) but not price/ice or monkey/key
    if (target.length >= 3 && hint.startsWith(target) && hint.length - target.length >= 3) return true;
    if (target.length >= 3 && hint.endsWith(target) && hint.length - target.length >= 4) return true;
    const [a, b] = hint.length < target.length ? [hint, target] : [target, hint];
    return a.length >= 4 && b.includes(a);
  }

  const api = { Engine, normalize, formClash };
  if (typeof module !== 'undefined') module.exports = api; else root.HW = api;
})(this);
