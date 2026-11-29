import os, numpy as np, gensim
from scipy.stats import spearmanr

names = ['glove', 'fasttext', 'word2vec', 'numberbatch']
models = {}
for n in names:
    z = np.load(f'./{n}.npz')
    M = z['M']; M = M / np.linalg.norm(M, axis=1, keepdims=True)
    models[n] = dict(zip(z['words'].tolist(), M))
common = set.intersection(*[set(m) for m in models.values()])
# ensemble: concat of numberbatch + word2vec (each unit-normalized)
models['nb+w2v'] = {w: np.concatenate([models['numberbatch'][w], models['word2vec'][w]]) / np.sqrt(2) for w in common}
order = [w for w in models['glove'] if w in common]  # frequency order
print('common vocab', len(order))
mats = {n: np.stack([m[w] for w in order]) for n, m in models.items()}
idx = {w: i for i, w in enumerate(order)}

td = os.path.join(os.path.dirname(gensim.__file__), 'test', 'test_data')
def load_pairs(fn, a, b, s, skip=1, sep='\t'):
    out = []
    for i, line in enumerate(open(os.path.join(td, fn))):
        if i < skip or line.startswith('#'): continue
        p = line.strip().split(sep)
        out.append((p[a].lower(), p[b].lower(), float(p[s])))
    return out
simlex = load_pairs('simlex999.txt', 0, 1, 2)
ws353 = load_pairs('wordsim353.tsv', 0, 1, 2, skip=0)

def bench(n, pairs):
    m = models[n]; g, h = [], []
    for a, b, s in pairs:
        if a in common and b in common:
            g.append(s); h.append(float(m[a] @ m[b]))
    return spearmanr(g, h).correlation, len(g)

print(f"\n{'model':12} {'SimLex-999 (similarity)':>24} {'WordSim353 (relatedness)':>26}")
for n in mats:
    s1, c1 = bench(n, simlex); s2, c2 = bench(n, ws353)
    print(f"{n:12} {s1:>18.3f} (n={c1}) {s2:>20.3f} (n={c2})")

def rank(n, a, b):
    M = mats[n]; c = M @ M[idx[a]]; c[idx[a]] = -9
    return int((c > c[idx[b]]).sum()) + 1

pairs = [('phone', 'cellphone'), ('train', 'railway'), ('cat', 'dog'), ('banana', 'coconut'),
         ('airport', 'airplane'), ('car', 'automobile'), ('doctor', 'physician'), ('gift', 'present'),
         ('sofa', 'couch'), ('ocean', 'sea'), ('coffee', 'tea'), ('king', 'queen')]
print('\nRank of 2nd word among 1st word\'s neighbors (lower = closer; synonyms should be ~1-10, siblings like cat/dog further):')
print(f"{'pair':22}" + ''.join(f"{n:>13}" for n in mats))
for a, b in pairs:
    if a in idx and b in idx:
        print(f"{a+'-'+b:22}" + ''.join(f"{rank(n,a,b):>13}" for n in mats))

def nn(n, w, k=10):
    M = mats[n]; c = M @ M[idx[w]]; c[idx[w]] = -9
    return [order[i] for i in np.argsort(-c)[:k]]
for w in ['wedding', 'piano', 'dragon', 'coffee', 'hospital', 'rainbow', 'pirate', 'apple', 'cat', 'banana']:
    print(f'\n== {w}')
    for n in mats:
        print(f"  {n:12} {', '.join(nn(n, w))}")
