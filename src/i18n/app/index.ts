import { getLang } from '@/lib/market';
import { de } from './de';
import { fr } from './fr';

/**
 * App-wide text translation for the country test copy.
 *
 * Each piece of English text is its own key: `t('Bills')`. German and French
 * live in de.ts and fr.ts. Text that isn't translated yet falls back to the
 * English, so nothing ever shows blank. In South Africa (and the live app)
 * the language is always English, so t() returns the text unchanged.
 *
 * Use {name} placeholders for values: t('Hi {name}', { name }).
 */
const DICTS: Record<string, Record<string, string>> = { de, fr };

const LANG = getLang();
const DICT: Record<string, string> | undefined = DICTS[LANG];

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = (DICT && DICT[text]) || text;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

export function currentLang(): string {
  return LANG;
}
