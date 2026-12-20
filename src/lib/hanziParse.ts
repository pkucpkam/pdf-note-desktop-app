/**
 * Vocabulary list parsing for Chinese writing-practice sheets.
 *
 * One word per line:   汉字 <sep> pinyin <sep> nghĩa
 * Separators: Tab, |, ;, , (tried in that order — the first one present wins).
 * The meaning may itself contain the separator: everything after the 2nd
 * separator is the meaning. Pinyin and meaning are optional.
 * Lines starting with # are comments. A header row ("hanzi,pinyin,...") is skipped
 * automatically because it contains no Chinese characters.
 * Numbered pinyin (ni3 hao3, lu:4, nv3) is converted to tone marks.
 */

export interface HanziWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

export interface ParseResult {
  words: HanziWord[];
  /** 1-based line numbers that had content but no Chinese characters */
  skipped: number[];
}

const HAN = /\p{Script=Han}/u;
const SEPARATORS = ["\t", "|", "；", ";", "，", ","];

const MARKS: Record<string, string> = {
  a: "āáǎà",
  e: "ēéěè",
  i: "īíǐì",
  o: "ōóǒò",
  u: "ūúǔù",
  ü: "ǖǘǚǜ",
};

function markSyllable(raw: string, tone: number): string {
  let s = raw.replace(/u:|v/g, "ü").replace(/U:|V/g, "Ü");
  if (tone < 1 || tone > 4) return s;
  const lower = s.toLowerCase();
  let idx = lower.indexOf("a");
  if (idx < 0) idx = lower.indexOf("e");
  if (idx < 0 && lower.includes("ou")) idx = lower.indexOf("o");
  if (idx < 0) {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ("iouü".includes(lower[i])) { idx = i; break; }
    }
  }
  if (idx < 0) return s;
  const ch = lower[idx];
  let marked = MARKS[ch][tone - 1];
  if (s[idx] !== ch) marked = marked.toUpperCase();
  return s.slice(0, idx) + marked + s.slice(idx + 1);
}

/** "ni3 hao3" / "ni3hao3" / "lü4" / "nv3" → "nǐ hǎo" / "nǐhǎo" / "lǜ" / "nǚ" */
export function numberedPinyinToMarks(text: string): string {
  if (!/[a-zü:]\s*[0-5]/i.test(text)) return text;
  return text.replace(/([a-zA-ZüÜ:]+?)([0-5])(?![0-9])/g, (_m, syl: string, t: string) =>
    markSyllable(syl, Number(t))
  );
}

// ─── Pinyin recognition ──────────────────────────────────────────────
// Validates syllable STRUCTURE (initial + final), so Vietnamese words that
// happen to use pinyin-like accents ("mèo", "con", "bạn") are not mistaken
// for pinyin.
const INIT = "zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw]";
const FINALS =
  "iang|iong|uang|ueng|iao|ian|uai|uan|ang|eng|ing|ong|van|ai|ei|ui|ao|ou|iu|ie|ue|ve|er|an|en|in|un|vn|ia|ua|uo|a|o|e|i|u|v";
// First syllable may start with a vowel; later ones need an initial (or an apostrophe)
const SYLLABLES = new RegExp(`^(?:(?:${INIT})?(?:${FINALS})r?)(?:(?:${INIT})(?:${FINALS})r?)*$`);
const TONE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]|[a-zü:][1-5]/i;

function isPinyinToken(tok: string): boolean {
  if (!/^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜv:0-5'’]+$/.test(tok)) return false;
  return tok.split(/['’]/).every((part) => {
    if (!part) return false;
    const base = part
      .normalize("NFD")
      .replace(/[uU]\u0308/g, "v") // ü → v (keep the umlaut distinct)
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/u:/g, "v")
      .replace(/ü/g, "v")
      .replace(/[0-5]/g, "");
    return SYLLABLES.test(base);
  });
}

const tokens = (s: string) => s.split(/[\s·\-]+/).filter(Boolean);

/** Whole string is pinyin: every token is a valid syllable sequence, at least one has a tone */
function looksLikePinyin(s: string): boolean {
  const t = tokens(s);
  return t.length > 0 && t.every(isPinyinToken) && t.some((x) => TONE.test(x));
}

/** "nǐ hǎo xin chào" → leading toned pinyin tokens vs the rest */
function splitLeadingPinyin(s: string): [string, string] {
  const t = tokens(s);
  let n = 0;
  while (n < t.length && isPinyinToken(t[n]) && TONE.test(t[n])) n++;
  return [t.slice(0, n).join(" "), s.trim().split(/\s+/).slice(n).join(" ")];
}

export function parseVocabulary(text: string): ParseResult {
  const words: HanziWord[] = [];
  const skipped: number[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);

  lines.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;

    const sep = SEPARATORS.find((s) => line.includes(s));
    let parts = sep ? line.split(sep).map((p) => p.trim().replace(/^"|"$/g, "")) : [line];
    if (sep && parts.length > 3) parts = [parts[0], parts[1], parts.slice(2).join(sep === "\t" ? " " : `${sep} `)];

    // Without separator: "你好 nǐ hǎo xin chào" → Han prefix, toned pinyin, rest = meaning
    if (!sep) {
      const m = line.match(/^([\p{Script=Han}·]+)\s*(.*)$/u);
      if (m) {
        const [py, rest] = splitLeadingPinyin(m[2]);
        parts = [m[1], py, rest];
      } else parts = [line];
    }

    const hanzi = parts[0] ?? "";
    if (!HAN.test(hanzi)) {
      skipped.push(i + 1);
      return;
    }
    let pinyin = "";
    let meaning = "";
    if (parts.length >= 3) {
      pinyin = parts[1];
      meaning = parts[2];
    } else if (parts.length === 2) {
      if (looksLikePinyin(parts[1])) pinyin = parts[1];
      else meaning = parts[1];
    }
    words.push({
      hanzi: hanzi.replace(/\s+/g, ""),
      pinyin: numberedPinyinToMarks(pinyin),
      meaning,
    });
  });

  return { words, skipped };
}

export const SAMPLE_VOCAB = `# Mỗi dòng: chữ Hán | pinyin | nghĩa  (dùng Tab, | , ; hoặc dấu phẩy)
你好 | nǐ hǎo | xin chào
谢谢 | xiè xie | cảm ơn
学习 | xué xí | học tập
朋友 | péng you | bạn bè
中国 | Zhōng guó | Trung Quốc
老师 | lao3 shi1 | giáo viên
喜欢 | xi3 huan | thích
水 | shuǐ | nước`;
