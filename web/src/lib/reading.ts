/**
 * Reading counts and reading time, shared by the site (lib/posts.ts `minutes`) and the
 * admin's status line, so both show the same number.
 *
 *   SYLLABLE_BOUNDARY   the Burmese syllable rule (lib/burmese.ts uses it for line breaks)
 *   countText(plain)    { words, syllables }: words outside Myanmar text, Burmese syllables
 *   readingMinutes(plain)
 *
 * Words: whitespace-separated tokens, as Hugo ReadingTime counts them; Myanmar text is
 * taken out first. Burmese writes words without spaces, so its whitespace tokens are
 * whole phrases. Burmese counts syllables instead, by the same rule that places the line
 * breaks. Text without Myanmar characters counts exactly as before (213 words a minute).
 */

/**
 * Position between a (Myanmar, not virama) and b (a syllable start). See lib/burmese.ts:
 * a syllable starts at a consonant, an independent vowel, a symbol or the first digit of a
 * digit run, except a consonant after a virama or with an asat next.
 */
export const SYLLABLE_BOUNDARY = new RegExp(
  "(?<=[\\u1000-\\u1038\\u103A-\\u109F])" +
    "(?=" +
    "[\\u1000-\\u1021\\u1023-\\u102A\\u103F\\u104C-\\u104F](?![\\u103A\\u1039]|\\u1037\\u103A)" +
    "|(?<![\\u1040-\\u1049])[\\u1040-\\u1049]" +
    ")",
  "gu",
);

/** English words a minute (Hugo ReadingTime). */
export const WORDS_PER_MINUTE = 213;
/** Burmese syllables a minute: about 213 English words of about 1.4 syllables each. */
export const SYLLABLES_PER_MINUTE = 300;

const MM_RUN = /[က-႟]+/gu;
const MM_PUNCT = /[၊။]/gu; // ၊ ။
const MM_SYLLABLE_START = /[က-ဪဿ၀-၉၌-၏]/u;

export function countText(plain: string): { words: number; syllables: number } {
  let syllables = 0;
  const rest = plain.replace(MM_RUN, (run) => {
    for (const part of run.split(MM_PUNCT)) {
      if (!MM_SYLLABLE_START.test(part)) continue; // signs or punctuation only
      // a piece that starts with a sign (after ၊ or ။) belongs to the syllable before it
      syllables += part.split(SYLLABLE_BOUNDARY).filter((p) => MM_SYLLABLE_START.test(p[0])).length;
    }
    return " ";
  });
  return { words: rest.split(/\s+/).filter(Boolean).length, syllables };
}

/** Minutes to read: words at 213 and syllables at 300 a minute, rounded up, at least 1. */
export function readingMinutes(plain: string): number {
  const { words, syllables } = countText(plain);
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE + syllables / SYLLABLES_PER_MINUTE));
}
