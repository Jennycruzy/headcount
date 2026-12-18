'use strict';
// Small text helpers.

const INLINE = new Set(['text', 'mention', 'emoji', 'inlineCard', 'status', 'date', 'hardBreak']);

/**
 * Plain text of an Atlassian Document Format body (or a string, which older projects return). Paragraphs, list items and table cells
 * are kept apart by a space, so words from two lines never run together. Empty, missing or malformed bodies give ''.
 */
function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return ' ';
  if (node.type === 'mention' || node.type === 'emoji' || node.type === 'status') return (node.attrs && (node.attrs.text || node.attrs.shortName)) || '';
  if (node.type === 'inlineCard') return (node.attrs && node.attrs.url) || '';
  const parts = (Array.isArray(node.content) ? node.content : []).map(adfText);
  const inline = (Array.isArray(node.content) ? node.content : []).every((c) => c && INLINE.has(c.type));
  return parts.join(inline ? '' : ' ');
}

/** The text a request is matched on: its summary and a trimmed description. Sample pointers are not text. */
function requestText(summary, description) {
  const d = adfText(description).replace(/\s+/g, ' ').trim();
  if (/^Public request [A-Z]+-\d+: https?:\/\//.test(d)) return { title: summary, text: '' };
  return { title: summary, text: d.slice(0, 300) };
}

/** A title for a new idea, drafted from the request: no trailing full stop, no leading filler, one line, 100 characters at most. */
function draftIdeaTitle(summary) {
  let t = String(summary || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(please|pls|hi|hello|we need|we would like|i would like|i want|can you|could you|feature request:?)\s+/i, '');
  t = t.replace(/[.!?\s]+$/, '');
  if (!t) return 'New idea';
  t = t[0].toUpperCase() + t.slice(1);
  // Cut by whole characters, so an emoji is never split in half.
  const chars = Array.from(t);
  return chars.length > 100 ? `${chars.slice(0, 97).join('').trimEnd()}...` : t;
}

const withTimeout = (promise, ms, onTimeout) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(onTimeout()), ms);
  promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});

module.exports = { adfText, requestText, draftIdeaTitle, withTimeout };
