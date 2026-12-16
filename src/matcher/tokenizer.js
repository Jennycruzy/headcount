'use strict';
// BERT WordPiece tokenizer (uncased) that produces the same ids as the Hugging Face tokenizer
// for bge-small-en-v1.5. It has no dependencies so it runs inside a Forge function.

const CJK = [
  [0x4e00, 0x9fff], [0x3400, 0x4dbf], [0x20000, 0x2a6df], [0x2a700, 0x2b73f],
  [0x2b740, 0x2b81f], [0x2b820, 0x2ceaf], [0xf900, 0xfaff], [0x2f800, 0x2fa1f],
];
const isCjk = (cp) => CJK.some(([a, b]) => cp >= a && cp <= b);
const isPunct = (ch) => /[!-/:-@[-`{-~]/.test(ch) || /\p{P}/u.test(ch);
const isControl = (ch) => ch !== '\t' && ch !== '\n' && ch !== '\r' && /\p{C}/u.test(ch);

function basicTokens(input) {
  let text = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    if (cp === 0 || cp === 0xfffd || isControl(ch)) continue;
    if (/\s/.test(ch)) text += ' ';
    else if (isCjk(cp)) text += ` ${ch} `;
    else text += ch;
  }
  text = text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
  const out = [];
  let cur = '';
  for (const ch of text) {
    if (/\s/.test(ch)) { if (cur) out.push(cur); cur = ''; }
    else if (isPunct(ch)) { if (cur) out.push(cur); out.push(ch); cur = ''; }
    else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function createTokenizer(vocabList, maxLength = 512) {
  const vocab = new Map();
  vocabList.forEach((tok, i) => { if (tok) vocab.set(tok, i); });
  const unk = vocab.get('[UNK]');
  const cls = vocab.get('[CLS]');
  const sep = vocab.get('[SEP]');

  function wordpiece(word) {
    if (word.length > 100) return [unk];
    const ids = [];
    let start = 0;
    while (start < word.length) {
      let end = word.length;
      let id = null;
      while (start < end) {
        const sub = (start > 0 ? '##' : '') + word.slice(start, end);
        if (vocab.has(sub)) { id = vocab.get(sub); break; }
        end -= 1;
      }
      if (id === null) return [unk];
      ids.push(id);
      start = end;
    }
    return ids;
  }

  function encode(text) {
    const ids = [cls];
    for (const word of basicTokens(text)) for (const id of wordpiece(word)) ids.push(id);
    if (ids.length > maxLength - 1) ids.length = maxLength - 1;
    ids.push(sep);
    return ids;
  }
  return { encode };
}

module.exports = { createTokenizer, basicTokens };
