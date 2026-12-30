// Snowball Russian stemmer (https://snowballstem.org/algorithms/russian/stemmer.html).
// Memory search uses the stem as an FTS5 prefix so one query matches every
// grammatical form of a word; the index itself stays unstemmed.

const VOWELS = "аеиоуыэюя";

const PERFECTIVE_GERUND_1 = ["вшись", "вши", "в"];
const PERFECTIVE_GERUND_2 = ["ившись", "ывшись", "ивши", "ывши", "ив", "ыв"];
const REFLEXIVE = ["ся", "сь"];
const ADJECTIVE = [
  "ими", "ыми", "его", "ого", "ему", "ому", "ее", "ие", "ые", "ое", "ей", "ий",
  "ый", "ой", "ем", "им", "ым", "ом", "их", "ых", "ую", "юю", "ая", "яя", "ою",
  "ею",
];
const PARTICIPLE_1 = ["ем", "нн", "вш", "ющ", "щ"];
const PARTICIPLE_2 = ["ивш", "ывш", "ующ"];
const VERB_1 = [
  "ете", "йте", "ешь", "нно", "ла", "на", "ли", "ем", "ло", "но", "ет", "ют",
  "ны", "ть", "й", "л", "н",
];
const VERB_2 = [
  "ейте", "уйте", "ила", "ыла", "ена", "ите", "или", "ыли", "ило", "ыло", "ено",
  "ует", "уют", "ены", "ить", "ыть", "ишь", "ей", "уй", "ил", "ыл", "им", "ым",
  "ен", "ят", "ит", "ыт", "ую", "ю",
];
const NOUN = [
  "иями", "ями", "ами", "ией", "иям", "ием", "иях", "ев", "ов", "ие", "ье", "еи",
  "ии", "ей", "ой", "ий", "ям", "ем", "ам", "ом", "ах", "ях", "ию", "ью", "ия",
  "ья", "а", "е", "и", "й", "о", "у", "ы", "ь", "ю", "я",
];
const DERIVATIONAL = ["ость", "ост"];
const SUPERLATIVE = ["ейше", "ейш"];

const byLength = (suffixes: string[]) =>
  [...suffixes].sort((a, b) => b.length - a.length);
const SORTED = {
  gerund1: byLength(PERFECTIVE_GERUND_1),
  gerund2: byLength(PERFECTIVE_GERUND_2),
  reflexive: byLength(REFLEXIVE),
  adjective: byLength(ADJECTIVE),
  participle1: byLength(PARTICIPLE_1),
  participle2: byLength(PARTICIPLE_2),
  verb1: byLength(VERB_1),
  verb2: byLength(VERB_2),
  noun: byLength(NOUN),
  derivational: byLength(DERIVATIONAL),
  superlative: byLength(SUPERLATIVE),
};

const isVowel = (char: string) => VOWELS.includes(char);

/** Start of the region after the first vowel-consonant pair at or after `from`. */
function regionAfterVowelConsonant(word: string, from: number): number {
  for (let i = from + 1; i < word.length; i++) {
    if (!isVowel(word[i]!) && isVowel(word[i - 1]!)) return i + 1;
  }
  return word.length;
}

/** Longest suffix of `region` from `suffixes`, or null. */
function findSuffix(region: string, suffixes: string[]): string | null {
  return suffixes.find((suffix) => region.endsWith(suffix)) ?? null;
}

/** Suffix that must follow а or я (which stay in the word), else a group-2 suffix. */
function findGroupedSuffix(
  region: string,
  group1: string[],
  group2: string[],
): string | null {
  const first = group1.find((suffix) => {
    const before = region.length - suffix.length - 1;
    return (
      region.endsWith(suffix) && before >= 0 && "ая".includes(region[before]!)
    );
  });
  const second = findSuffix(region, group2);
  if (first === undefined) return second;
  if (second === null) return first;
  return second.length > first.length ? second : first;
}

const cut = (word: string, suffix: string) =>
  word.slice(0, word.length - suffix.length);

export function stemRussian(input: string): string {
  const word = input.toLowerCase().replaceAll("ё", "е");
  if (!/^[а-я]+$/u.test(word)) return word;

  let rvStart = word.length;
  for (let i = 0; i < word.length; i++) {
    if (isVowel(word[i]!)) {
      rvStart = i + 1;
      break;
    }
  }
  const prefix = word.slice(0, rvStart);
  let rv = word.slice(rvStart);
  // R2 measured from the word start, then shifted into RV coordinates.
  const r1 = regionAfterVowelConsonant(word, 0);
  const r2Start = Math.max(0, regionAfterVowelConsonant(word, r1) - rvStart);

  // Step 1
  const gerund = findGroupedSuffix(rv, SORTED.gerund1, SORTED.gerund2);
  if (gerund !== null) {
    rv = cut(rv, gerund);
  } else {
    const reflexive = findSuffix(rv, SORTED.reflexive);
    if (reflexive !== null) rv = cut(rv, reflexive);
    const adjective = findSuffix(rv, SORTED.adjective);
    if (adjective !== null) {
      rv = cut(rv, adjective);
      const participle = findGroupedSuffix(
        rv,
        SORTED.participle1,
        SORTED.participle2,
      );
      if (participle !== null) rv = cut(rv, participle);
    } else {
      const verb = findGroupedSuffix(rv, SORTED.verb1, SORTED.verb2);
      if (verb !== null) {
        rv = cut(rv, verb);
      } else {
        const noun = findSuffix(rv, SORTED.noun);
        if (noun !== null) rv = cut(rv, noun);
      }
    }
  }

  // Step 2
  if (rv.endsWith("и")) rv = rv.slice(0, -1);

  // Step 3
  const derivational = findSuffix(rv, SORTED.derivational);
  if (
    derivational !== null &&
    rv.length - derivational.length >= r2Start
  ) {
    rv = cut(rv, derivational);
  }

  // Step 4
  if (rv.endsWith("нн")) {
    rv = rv.slice(0, -1);
  } else {
    const superlative = findSuffix(rv, SORTED.superlative);
    if (superlative !== null) {
      rv = cut(rv, superlative);
      if (rv.endsWith("нн")) rv = rv.slice(0, -1);
    } else if (rv.endsWith("ь")) {
      rv = rv.slice(0, -1);
    }
  }

  return prefix + rv;
}
