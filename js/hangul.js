// Search helper. Hangul is compared letter by letter (jamo), so a half-typed syllable still matches,
// and so does a Korean word typed with the keyboard left in English.
const L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', M = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const T = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const SPLIT = { 'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ',
  'ㅘ': 'ㅗㅏ', 'ㅙ': 'ㅗㅐ', 'ㅚ': 'ㅗㅣ', 'ㅝ': 'ㅜㅓ', 'ㅞ': 'ㅜㅔ', 'ㅟ': 'ㅜㅣ', 'ㅢ': 'ㅡㅣ' };
const KEYS = {}; [...'qwertyuiopasdfghjklzxcvbnmQWERTOP'].forEach((k, i) => { KEYS[k] = 'ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡㅃㅉㄸㄲㅆㅒㅖ'[i]; });
const split = (s) => [...s].map(c => SPLIT[c] || c).join('');

export function jamo(s) {
  let o = '';
  for (const c of s) {
    const i = c.charCodeAt(0) - 0xAC00;
    o += (i >= 0 && i < 11172) ? L[Math.floor(i / 588)] + M[Math.floor(i % 588 / 28)] + T[i % 28] : c.toLowerCase();
  }
  return split(o).replace(/\s+/g, '');
}
export function fromKeys(s) { return split([...s].map(c => KEYS[c] || KEYS[c.toLowerCase()] || c).join('')).replace(/\s+/g, ''); }
