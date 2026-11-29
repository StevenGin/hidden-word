// Similarity engine: GloVe cosine similarity, rescaled per hidden word by neighbor rank
// so scores mean the same thing for every word:
//   99.5 = the single nearest word, 95 = the Kth nearest (K = hitRank, default 10),
//   88 = top 100, 65 = top 1,000, 30 = top 10,000.
// So K words per hidden word clear the 95% bar.
(function (root) {
  const SCORES = [99.5, 95, 88, 65, 30];

  function Engine(data) {
    this.dim = data.dim;
    this.words = data.words.split('|');
    this.nouns = data.nouns;
    this.index = new Map(this.words.map((w, i) => [w, i]));
    const bin = (typeof atob === 'function')
      ? atob(data.vecs)
      : Buffer.from(data.vecs, 'base64').toString('binary');
    const v = new Int8Array(bin.length);
    for (let i = 0; i < bin.length; i++) v[i] = (bin.charCodeAt(i) << 24) >> 24;
    this.vecs = v;
    this.s2 = data.scale * data.scale;
    this.cache = new Map();
    this.hitRank = 10;
    // Ranks are counted among the most common words only, so rare words and misspellings
    // can still be used as hints but don't crowd out normal words at the top.
    this.ref = Math.min(data.ref || 50000, this.words.length);
  }

  Engine.prototype.setHitRank = function (k) {
    k = Math.max(2, Math.min(50, Math.round(k) || 10));
    if (k !== this.hitRank) { this.hitRank = k; this.cache.clear(); }
  };

  Engine.prototype.has = function (w) { return this.index.has(normalize(w)); };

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
    const n = this.ref, all = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) if (i !== t) all[j++] = this.cos(t, i);
    const sorted = all.slice(0, j).sort().reverse();
    const RANKS = [1, this.hitRank, Math.max(100, this.hitRank * 4), 1000, 10000];
    const anchors = RANKS.map(r => sorted[Math.min(r, sorted.length) - 1]);
    const p = { t, anchors, min: sorted[sorted.length - 1], sorted };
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
    return Math.round(Math.min(99.9, Math.max(0, s)) * 10) / 10;
  };

  // Rank of word among target's neighbors (1 = nearest)
  Engine.prototype.rank = function (target, word) {
    const p = this.profile(target), i = this.index.get(normalize(word));
    if (i === undefined) return null;
    const c = this.cos(p.t, i);
    let lo = 0, hi = p.sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (p.sorted[m] > c) lo = m + 1; else hi = m; }
    return lo + 1;
  };

  // Nearest neighbors (for the end-of-turn reveal)
  Engine.prototype.nearest = function (target, k, exclude) {
    const p = this.profile(target), n = this.ref, out = [];
    for (let i = 0; i < n; i++) if (i !== p.t) out.push([i, this.cos(p.t, i)]);
    out.sort((x, y) => y[1] - x[1]);
    const res = [];
    for (const [i] of out) {
      const w = this.words[i];
      if (formClash(target, w) || (exclude && exclude(w))) continue;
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
