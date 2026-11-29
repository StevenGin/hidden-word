"""Extract vectors for a shared vocabulary from each candidate model -> npz."""
import gzip, json, re, sys, numpy as np

voc_src = open('words.js').read()
words = json.loads(re.search(r'words:("[^"]*")', voc_src).group(1)).split('|')
V = set(words)
print('vocab', len(words))

def save(name, d):
    ws = [w for w in words if w in d]
    M = np.stack([d[w] for w in ws]).astype(np.float32)
    np.savez(f'./{name}.npz', words=np.array(ws), M=M)
    print(name, 'coverage', len(ws), '/', len(words))

which = sys.argv[1]
if which == 'glove':
    d = {}
    with gzip.open('./glove50.gz', 'rt') as f:
        for line in f:
            p = line.rstrip().split(' ')
            if p[0] in V and p[0] not in d and len(p) > 10: d[p[0]] = np.asarray(p[1:], np.float32)
    save('glove', d)
elif which == 'fasttext':
    d = {}
    with gzip.open('./fasttext-wiki-news-subwords-300.gz', 'rt', encoding='utf8', errors='ignore') as f:
        f.readline()
        for line in f:
            w, _, rest = line.partition(' ')
            if w in V and w not in d: d[w] = np.asarray(rest.split(), np.float32)
    save('fasttext', d)
elif which == 'numberbatch':
    d = {}
    with gzip.open('./conceptnet-numberbatch-17-06-300.gz', 'rt', encoding='utf8') as f:
        f.readline()
        for line in f:
            if not line.startswith('/c/en/'): continue
            w, _, rest = line.partition(' ')
            w = w[6:]
            if w in V and w not in d: d[w] = np.asarray(rest.split(), np.float32)
    save('numberbatch', d)
elif which == 'word2vec':
    from gensim.models import KeyedVectors
    kv = KeyedVectors.load_word2vec_format('./word2vec-google-news-300.gz', binary=True, limit=1000000)
    d = {}
    for w in kv.index_to_key:  # frequency order; prefer exact lowercase form
        if w in V and w not in d: d[w] = kv[w]
    for w in kv.index_to_key:
        lw = w.lower()
        if lw in V and lw not in d: d[lw] = kv[w]
    save('word2vec', d)
