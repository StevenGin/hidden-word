# Hidden Word: party edition

A local party version of the "Hidden Word" game from *The Devil's Plan 3*. One laptop is the setter's private screen. A second window goes on the TV for everyone. Guesses are written on paper.

Everything runs in the browser and works offline. The similarity scoring uses bundled word vectors for 120,000 English words (ConceptNet Numberbatch blended with word2vec), so there are no API keys or servers.

## Setup

1. Open `index.html` in Chrome or Edge. You can use the GitHub Pages link or just double-click the file after cloning or downloading.
2. Plug the TV into the laptop as an **extended** display (not mirrored).
3. Click **Open TV window**, drag the new window onto the TV, then click the red button once to turn on sound and full screen.
4. Enter player names and click **Start game**.

The laptop shows one big action at a time, and **Enter** always does the obvious next step. Scores (with ± to fix mistakes), Undo and the TV window button are in the top bar. Once a hint is revealed, guessing starts automatically after 4 seconds (you can turn that off on the setup screen). The two windows sync automatically, and the TV never receives the hidden word until it's revealed. The game is saved in the browser, so refreshing either window doesn't lose anything. **Undo** reverses any mistake.

## Rules

- Each round, every player takes one turn as the **setter**, in a shuffled order. Everyone else guesses.
- The setter has a private envelope of 5 nouns and picks one as the hidden word. Unused words carry over to later rounds.
- **Hint (each stage):** the setter types one-word hints on the laptop until one scores **95%+** similarity. By default the 25 closest distinct words reach 95%, plus any direct synonyms, which don't use up one of the 10 spots. Every miss is also shown on the TV with its score, so misses give information away. The goal is to hit 95% quickly with a hint people can't easily crack.
- After **20** misses, or when time runs out, the game reveals the **closest word** to the hidden word instead, which usually gives it away.
- **Guess:** everyone else secretly writes a guess on paper before the timer ends, then all papers are revealed together. The setter ticks off who was right. There's also a "check a guess" box for close calls like plurals.
- If anyone is right, they score **1** point and the turn ends. If nobody is right, the setter scores **1 / 2 / 3** and play moves on to the next stage, where the setter needs another 95% hint. Surviving all three stages is worth 6.
- Scores double from round 2 on. Highest total wins.

You can change all the numbers on the setup screen (tries, timers, threshold, how many words reach 95%, points, rounds). You can also hide missed tries from the TV, so only the 95% hint is shown.

## How scores work

Raw similarity numbers mean different things for different words, so scores are calibrated by **rank** among the 50,000 most common words. Rarer words (moggie, dosh, frappuccino) can still be used as hints and get a score, but they don't take up the top spots:

| Score | Meaning |
|---|---|
| 99.5% | the single closest word |
| 95% | the 25th closest (the setup screen can change this number) |

Three kinds of words don't use up a rank spot:

- **Plurals** share a spot with their singular (kitten and kittens count once).
- **Direct synonyms** of the hidden word still score 95%+, but don't use up a spot, so words with many synonyms still leave room for creative hints. Synonyms come from WordNet, and are kept only if the vectors also rank them in the top 100, which drops wrong senses like cat → guy. About half the hidden words have at least one.
- **Words that are blocked as hints** (plurals and compounds of the hidden word).
| 88% | top 100 |
| 65% | top 1,000 |
| 30% | top 10,000 |

The show's own rules say 95% ends the hints. Korean fan remakes put that bar at about the top 3 to top 10 words, and 10 is a good middle ground. Use **Try the scorer** on the setup screen to play with it.

### Why these vectors

Four free English vector sets were compared on SimLex-999, a benchmark of human ratings of how *similar* (not just related) word pairs are. Higher is better:

| Vectors | SimLex-999 | WordSim-353 |
|---|---|---|
| GloVe (2014) | 0.30 | 0.55 |
| fastText wiki-news | 0.45 | 0.70 |
| word2vec Google News | 0.45 | 0.70 |
| ConceptNet Numberbatch 17.06 | **0.65** | **0.82** |
| **Numberbatch + word2vec (used)** | 0.58 | 0.79 |

Numberbatch alone scores best but has odd neighbors (apple → ipad, acer; dragon → kirin, naga). Averaging with word2vec fixes most of those (apple → pear, fruit) at a small cost. The vocabulary is the 120,000 most frequent single words in word2vec that Numberbatch also has, so it includes proper nouns (paris, starbucks, vesuvius) and newer words (meow, barista, hashtag). Words newer than about 2017 (selfie, emoji, tiktok) and two-word phrases aren't included. The vectors are compressed to 200 dimensions and int8. To rerun the comparison, see `tools/eval/`.

Limits: static word vectors still rate "siblings" close, so cat–dog clears 95%. Plurals, words containing the hidden word, and compounds built on short hidden words (catnip or wildcat for cat) are blocked as hints.

## Files

- `index.html`, `app.js`, `style.css`: the game (host view, and the TV view at `?view=tv`)
- `scoring.js`: the similarity engine
- `words.js`: the vocabulary, the hidden-word list, and int8-quantized vectors (generated)
- `tools/nouns.txt`: the hidden-word pool. Edit it and rebuild to change which words come up.
- `tools/build_vectors.py`: rebuilds `words.js`. Download `conceptnet-numberbatch-17-06-300` and `word2vec-google-news-300` from the [gensim-data releases](https://github.com/RaRe-Technologies/gensim-data/releases). Then run (needs about 3 GB of RAM):

  ```
  pip install numpy gensim
  python3 tools/build_vectors.py conceptnet-numberbatch-17-06-300.gz word2vec-google-news-300.gz 120000 200
  ```
- `synonyms.js`: confirmed synonyms for each hidden word (generated)
- `tools/wordnet_synonyms.py` and `tools/build_synonyms.js`: rebuild `synonyms.js` from [Open English WordNet](https://github.com/globalwordnet/english-wordnet/releases) (`english-wordnet-2024.xml.gz`). Run `python3 tools/wordnet_synonyms.py english-wordnet-2024.xml.gz`, then `node tools/build_synonyms.js`.
- `tools/eval/`: the scripts behind the vector comparison above

Word vectors: [ConceptNet Numberbatch](https://github.com/commonsense/conceptnet-numberbatch) 17.06 (Speer, Chin & Havasi, 2017), CC BY-SA 4.0, so `words.js` is CC BY-SA 4.0 too. [word2vec Google News](https://code.google.com/archive/p/word2vec/) (Mikolov et al., 2013), Apache 2.0. Synonyms: [Open English WordNet](https://en-word.net/) 2024, CC BY 4.0.
