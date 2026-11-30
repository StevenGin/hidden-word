# Hidden Word: party edition

A local party version of the "Hidden Word" game from *The Devil's Plan 3*. One laptop is the setter's private screen. A second window goes on the TV for everyone. Guesses are written on paper.

Everything runs in the browser and works offline. The similarity scoring uses bundled word vectors for 120,000 English words (ConceptNet Numberbatch blended with word2vec), so there are no API keys or servers.

## Setup

1. Open `index.html` in Chrome or Edge. You can use the GitHub Pages link or just double-click the file after cloning or downloading.
2. Plug the TV into the laptop as an **extended** display (not mirrored).
3. Click **Open TV window**, drag the new window onto the TV, then click the red button once to turn on sound and full screen.
4. Enter player names. You can also add **your own envelope words** (inside jokes, the birthday person's name). Each one is guaranteed to land in someone's envelope.
5. Click **Practice round first** to have the computer set one word while everyone learns the game (no points), or **Start game**.

The version number (like `v19`) shows on the setup screen and in the TV's top-left corner. If it doesn't match the latest version, hard-refresh (Cmd+Shift+R or Ctrl+Shift+R).

### Using it

- **The laptop shows one big action at a time.** **Enter** always does the obvious next step.
- **The top bar** has **Rules on TV** (a how-to-play slide), **Scores** (with ± to fix mistakes), the TV window, **Undo** and **End**.
- **The rules slide is on the TV automatically** while the first word is being picked.
- **Visuals:** an envelope opens and deals its word cards on the laptop, the TV shows the setter's envelope and a locked-in card, hints flip in with their score counting up, and the reveal flips the hidden word with confetti.
- **The two windows sync automatically.** The TV never receives the hidden word until it's revealed.
- **The game is saved in the browser**, so refreshing either window doesn't lose anything.

## Rules

- Each round, every player takes one turn as the **setter**, in a shuffled order. Everyone else guesses.
- Every round, each player gets a **fresh envelope** of 5 nouns (round 1 words never come back), and the setter picks one as the hidden word.
- **Hint (each stage):** the setter types one-word hints on the laptop until one scores **95%+** similarity. That hint goes on the TV, and so does every miss with its score, so misses give information away too. The goal is to hit 95% quickly with a hint people can't easily crack. Each stage starts with **2 minutes**, and each miss adds **10 seconds**.
- After **10** misses, or when time runs out, the game reveals the **closest word** to the hidden word instead, which usually gives it away.
- **Guess:** once the hint is up, a guess timer starts automatically. Everyone else secretly writes one guess on paper.
- **Reveal:** papers are revealed, and the setter taps the name of everyone who wrote the right word.
- If anyone is right, they score **1** point and the turn ends. If nobody is right, the setter scores **1 / 2 / 3** and the next stage's hint timer starts right away, so the setter needs another 95% hint. Surviving all three stages is worth 6.
- Scores double from round 2 on. Highest total wins.

You can change all the numbers on the setup screen: tries, timers, seconds added per miss, threshold, how many words reach 95%, the closeness bar, the secondary-meaning bonus, points and rounds. You can also hide missed tries from the TV, or turn off automatic guessing.

**After the game**, the TV shows the final standings plus highlights: the sneakiest hint, the closest miss, the sharpest guesser, the toughest setter and the fastest hint. On the laptop, **Download game log** saves every hint, miss, guess and score as a JSON file. That file is useful for tuning the scoring.

## How scores work

Raw similarity numbers mean different things for different words, so scores are calibrated by **rank**: how far down a word sits among the hidden word's closest words.

| Score | Meaning |
|---|---|
| 99.5% | the single closest word |
| 95% | the 50th closest (the setup screen can change this number) |
| 88% | top 200 |
| 65% | top 1,000 |
| 30% | top 10,000 |

Two extras on top of the rank:

- **The closeness bar.** A hint also scores 95%+ if its raw similarity is at least **0.5**, as long as it's within the top 100. That helps words whose neighbors are packed tightly (piano, church), without opening up a whole category.
- **The weaker meaning's own top 20.** For double-meaning words, the game knows which meaning dominates in the data (for *bass*, the guitar; for *mouse*, the computer). A hint that leans toward a weaker meaning also passes if it's among the **20 closest words leaning that way**, so both meanings are playable by a fixed amount: *trout* or *walleye* for bass, *stocks* for bull, *walrus* for seal.

Altogether, each hidden word has roughly 50–110 common words that pass (a median of about 65), plus rare words and names that are as close as those, which people seldom type.

Ranks count only distinct real words, so these don't use up a spot:

- **Names, fragments and typos** (starbucks, ipad, maersk, cappucino). These can still be typed as hints and get a score from their meaning. They just don't count as one of the 25. "Real" means listed in WordNet, or an inflection of a word that is.
- **Plurals** share a spot with their singular (kitten and kittens count once).
- **Direct synonyms** of the hidden word still score 95%+, so words with many synonyms leave room for creative hints. Synonyms come from WordNet and are kept only if the vectors also rank them in the top 100, which drops wrong senses like cat → guy.
- **Words blocked as hints:** plurals, words containing the hidden word, and compounds of short hidden words (catnip or wildcat for cat).

The show's rules say a 95% hint ends the hint phase. Korean fan remakes put that bar at about the top 3 to top 10 words. 50 is friendlier for a party: below that, double-meaning words get squeezed, because their closest words are split between two meanings. Use **Try the scorer** on the setup screen to experiment.

### Why these vectors

Four free English vector sets were compared on SimLex-999, a benchmark of human ratings of how *similar* (not just related) word pairs are. Higher is better:

| Vectors | SimLex-999 | WordSim-353 |
|---|---|---|
| GloVe (2014) | 0.30 | 0.55 |
| fastText wiki-news | 0.45 | 0.70 |
| word2vec Google News | 0.45 | 0.70 |
| ConceptNet Numberbatch 17.06 | **0.65** | **0.82** |
| **Numberbatch + word2vec (used)** | 0.58 | 0.79 |

Numberbatch alone scores best but has odd neighbors (apple → ipad, acer; dragon → kirin, naga). Averaging with word2vec fixes most of those (apple → pear, fruit) at a small cost.

Other things tried that didn't help:

- weighting toward Numberbatch (the odd neighbors come back)
- adding fastText
- "all-but-the-top" post-processing
- counter-fitting to WordNet synonyms and antonyms (made it worse)

The vocabulary is the 120,000 most frequent single words in word2vec that Numberbatch also has. That includes proper nouns (paris, vesuvius) and newer words (meow, barista, hashtag). Words newer than about 2017 (selfie, emoji, tiktok) and two-word phrases aren't included. Vectors are compressed to 200 dimensions and int8.

Limits: static word vectors still rate "siblings" close, so cat–dog clears 95%.

### The hidden-word pool

`tools/nouns.txt` holds everyday nouns, and `tools/double.txt` holds 62 double-meaning ones. There are 510 hidden words in total, and every envelope gets at least two double-meaning words (players aren't told which ones). A setter can hint at one meaning while everyone chases the other.

**Words whose closest words are all "more of the same kind" were removed.** *Cat*'s closest words are just other animals, and *coffee*'s are just other drinks, which makes for flat hints. For each word, the game checked what share of its 50 closest words are synonyms or nouns in the same WordNet category (animal, food, artifact and so on). 109 words at 70% or higher were dropped, including most animals, foods, fruits, rooms and vehicles. Double-meaning words were kept regardless. The words that remain have more varied neighbors: *funeral* (mourners, casket, cemetery), *campfire* (embers, cookout), *rainbow* (shimmering, sparkly, pink).

A word goes in the double-meaning list only if **each** meaning can reach 95% on its own. Some examples:

| Word | One meaning | Another meaning |
|---|---|---|
| bass | guitar, baritone | trout, catfish |
| mole | spy, informant | freckle, burrow |
| notebook | diary, sketchbook | laptop, tablet |
| hole | crater, gap | putt, fairway |
| foot | toe, ankle | inch, yard |
| receiver | antenna, radio | quarterback |
| delta | river, estuary | epsilon, theta |

They were found by scanning WordNet for common words with meanings in different categories, checking which meanings the word vectors actually support, then reviewing by hand. Each entry lists a few anchor words per meaning; those anchors are how the game tells which meaning a hint leans toward.

Left out because one meaning barely registers in the data: key (lock 94, door 74), magnet, bat, bank (river), spring (coil), date (romantic), match (matchstick), knight (chess) and string (violin).

Also removed, as hard to hint at in an interesting way: generic objects (cup, box, sock, towel), abstract ideas (truth, freedom, time, luck), admin words (meeting, email, password, homework), seasons and times of day, and generic people (mother, teacher, friend). Add any of them back to `tools/nouns.txt` if you miss them.

**How the pool was grown to 510.** Candidates were the ~15,000 most common words. They were kept only if they passed every check:

1. A real dictionary noun, not a plural or a name.
2. Most of its 20 closest words are nouns. That screens out words whose data follows an adjective or verb sense, like *key* → crucial.
3. Under 70% "more of the same kind" among its 50 closest words.
4. Rated concrete (3.9+ of 5) and known by 97%+ of people, with at least modest everyday frequency, in the [Brysbaert et al. (2014) concreteness ratings](https://github.com/ArtsEngine/concreteness) of 40,000 English words.
5. Not already in the pool and not previously removed.

That left 626 candidates. They were reviewed by hand, dropping grim, crude or drug-related words, admin words, near-duplicates of existing words and bland words. The best 255 by neighbor variety and familiarity were added, with a few double-meaning favorites kept on purpose (anchor, cabinet, worm, boxer, cricket, pupil, ruler, conductor, rocker, bunker).

To test a candidate, use **Try the scorer** on the setup screen with a hint word for each meaning.

## Files

- `index.html`, `app.js`, `style.css`: the game (host view, and the TV view at `?view=tv`)
- `scoring.js`: the similarity engine
- `words.js`: the vocabulary and int8-quantized vectors (generated, 32 MB)
- `lexicon.js`: the hidden-word pool, real-word flags and confirmed synonyms (generated)
- `tools/nouns.txt`: the hidden-word pool. `tools/double.txt`: the double-meaning words. After editing either one, run `node tools/build_lexicon.js`.
- `tools/build_vectors.py`: rebuilds `words.js`. Download `conceptnet-numberbatch-17-06-300` and `word2vec-google-news-300` from the [gensim-data releases](https://github.com/RaRe-Technologies/gensim-data/releases), then run (needs about 3 GB of RAM):
  ```
  pip install numpy gensim
  python3 tools/build_vectors.py conceptnet-numberbatch-17-06-300.gz word2vec-google-news-300.gz 120000 200
  ```
- `tools/wordnet_synonyms.py`: extracts `tools/wordnet_raw.json` (synonyms) and `tools/wordnet_lemmas.txt` (dictionary words) from [Open English WordNet](https://github.com/globalwordnet/english-wordnet/releases) (`english-wordnet-2024.xml.gz`).
- `tools/build_lexicon.js`: builds `lexicon.js` from the above.
- `tools/eval/`: the scripts behind the vector comparison.

When you change the code, bump the `?v=` numbers in `index.html` and `VERSION` in `app.js`, so browsers load the new files.

Credits: [ConceptNet Numberbatch](https://github.com/commonsense/conceptnet-numberbatch) 17.06 (Speer, Chin & Havasi, 2017) is CC BY-SA 4.0, so `words.js` is CC BY-SA 4.0 too. [word2vec Google News](https://code.google.com/archive/p/word2vec/) (Mikolov et al., 2013) is Apache 2.0. [Open English WordNet](https://en-word.net/) 2024 is CC BY 4.0.
