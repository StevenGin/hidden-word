"""Extract WordNet noun synonyms for every hidden word in tools/nouns.txt.

Input: Open English WordNet LMF XML, e.g. english-wordnet-2024.xml.gz from
https://github.com/globalwordnet/english-wordnet/releases (CC BY 4.0).
Output: tools/wordnet_raw.json  {hidden word: [single-word synonyms from any noun sense]}
        tools/wordnet_lemmas.txt  every lowercase single-word dictionary entry (used to tell real words from names and typos)
Wrong-sense synonyms (cat -> guy, bozo) are filtered out later by build_synonyms.js.

Usage: python3 tools/wordnet_synonyms.py english-wordnet-2024.xml.gz
"""
import gzip, json, os, re, sys, xml.etree.ElementTree as ET
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__))
members, senses = defaultdict(set), defaultdict(list)
lemmas = set()  # every lowercase single-word lemma, any part of speech
for _, el in ET.iterparse(gzip.open(sys.argv[1]), events=('end',)):
    if el.tag == 'LexicalEntry':
        lem = el.find('Lemma')
        if lem is not None and re.match(r'^[a-z]+$', lem.get('writtenForm')):
            lemmas.add(lem.get('writtenForm'))
        if lem is not None and lem.get('partOfSpeech') == 'n':
            w = lem.get('writtenForm').lower()
            if re.match(r'^[a-z]+$', w):
                for s in el.findall('Sense'):
                    members[s.get('synset')].add(w); senses[w].append(s.get('synset'))
        el.clear()
nouns = list(dict.fromkeys(l.strip().lower() for l in open(os.path.join(HERE, 'nouns.txt')) if l.strip()))
nouns += [l.split(':')[0].strip().lower() for l in open(os.path.join(HERE, 'double.txt')) if ':' in l and not l.startswith('#')]
nouns = list(dict.fromkeys(nouns))
out = {w: sorted({m for s in senses[w] for m in members[s]} - {w}) for w in nouns}
json.dump(out, open(os.path.join(HERE, 'wordnet_raw.json'), 'w'), indent=0, sort_keys=True)
open(os.path.join(HERE, 'wordnet_lemmas.txt'), 'w').write('\n'.join(sorted(lemmas)) + '\n')
print('wrote tools/wordnet_raw.json for', len(out), 'words and tools/wordnet_lemmas.txt with', len(lemmas), 'lemmas')
