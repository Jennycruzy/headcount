'use strict';
// Small text helpers.

/** Plain text of an Atlassian Document Format body (or a string). */
function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfText).join(node.type === 'doc' ? '\n' : '');
  return inner;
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
  return t.length > 100 ? `${t.slice(0, 97).trimEnd()}...` : t;
}

const withTimeout = (promise, ms, onTimeout) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(onTimeout()), ms);
  promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});

module.exports = { adfText, requestText, draftIdeaTitle, withTimeout };
