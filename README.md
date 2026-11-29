# Hidden Word: party edition

A local party version of the "Hidden Word" game from *The Devil's Plan 3*. One laptop is the setter's private screen. A second window goes on the TV for everyone. Guesses are written on paper.

Everything runs in the browser and works offline. The similarity scoring uses bundled GloVe word vectors (50,000 English words), so there are no API keys or servers.

## Setup

1. Open `index.html` in Chrome or Edge. You can use the GitHub Pages link or just double-click the file after cloning or downloading.
2. Plug the TV into the laptop as an **extended** display (not mirrored).
3. Click **Open TV window**, drag the new window onto the TV, then click the red button once to turn on sound and full screen.
4. Enter player names and click **Start game**.

The two windows sync automatically, and the TV never receives the hidden word until it's revealed. The game is saved in the browser, so refreshing either window doesn't lose anything. **Undo** reverses any mistake.

## Rules

- Each round, every player takes one turn as the **setter**, in a shuffled order. Everyone else guesses.
- The setter has a private envelope of 5 nouns and picks one as the hidden word. Unused words carry over to later rounds.
- **Hint (each stage):** the setter types one-word hints on the laptop until one scores **95%+** similarity. Only that hint goes on the TV. The goal is a hint the AI rates as close but people can't easily crack. The TV shows how many tries the setter is taking.
- After **20** misses, or when time runs out, the game reveals the **closest word** to the hidden word instead, which usually gives it away.
- **Guess:** everyone else secretly writes a guess on paper before the timer ends, then all papers are revealed together. The setter ticks off who was right. There's also a "check a guess" box for close calls like plurals.
- If anyone is right, they score **6 / 3 / 1** points (stage 1 / 2 / 3) and the turn ends. If nobody is right, the setter scores **1 / 2 / 3** and play moves on to the next stage, where the setter needs another 95% hint. Surviving all three stages is worth 6.
- Scores double from round 2 on. Highest total wins.

You can change all the numbers on the setup screen (tries, timers, threshold, points, rounds). You can also choose to show the setter's missed tries on the TV.

## How scores work

The raw cosine similarity between GloVe vectors varies a lot from word to word, so scores are calibrated by **rank** among each hidden word's 50,000 neighbors:

| Score | Meaning |
|---|---|
| 99.5% | the single closest word |
| 95% | the 25th closest (so about 25 words can count as a valid hint) |
| 88% | top 100 |
| 65% | top 1,000 |
| 30% | top 10,000 |

Use **Try the scorer** on the setup screen to play with it.

GloVe learned word meanings from Wikipedia and news text, so some neighbors are surprising. For example, "apple" sits closest to *microsoft* and *iphone*. That's part of the fun.

## Files

- `index.html`, `app.js`, `style.css`: the game (host view, and the TV view at `?view=tv`)
- `scoring.js`: the similarity engine
- `words.js`: the vocabulary, the hidden-word list, and int8-quantized vectors (generated)
- `tools/nouns.txt`: the hidden-word pool. Edit it and rebuild to change which words come up.
- `tools/build_vectors.py`: rebuilds `words.js` from `glove-wiki-gigaword-100.gz` ([gensim-data release](https://github.com/RaRe-Technologies/gensim-data/releases/tag/glove-wiki-gigaword-100)):

  ```
  python3 tools/build_vectors.py glove-wiki-gigaword-100.gz 50000
  ```

Word vectors: [GloVe](https://nlp.stanford.edu/projects/glove/) (Pennington, Socher & Manning, 2014), Public Domain Dedication and License.
