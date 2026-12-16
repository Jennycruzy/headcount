'use strict';
// Compact storage for unit-length vectors: a 4-byte scale, then one signed byte per number, as base64 text.

function packVector(v) {
  let max = 0;
  for (let i = 0; i < v.length; i++) max = Math.max(max, Math.abs(v[i]));
  const buf = Buffer.alloc(4 + v.length);
  buf.writeFloatLE(max, 0);
  for (let i = 0; i < v.length; i++) buf.writeInt8(max ? Math.round((v[i] / max) * 127) : 0, 4 + i);
  return buf.toString('base64');
}

function unpackVector(text) {
  const buf = Buffer.from(text, 'base64');
  const max = buf.readFloatLE(0);
  const v = new Float32Array(buf.length - 4);
  let norm = 0;
  for (let i = 0; i < v.length; i++) { v[i] = (buf.readInt8(4 + i) / 127) * max; norm += v[i] * v[i]; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

module.exports = { packVector, unpackVector };
