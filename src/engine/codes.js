'use strict';
// The five codes people can see, each with its plain sentence (what happens next is in the sentence).

const CODES = {
  H001: "HEADCOUNT can't read this project. Ask a Jira admin to give the app access, then press Retry.",
  H002: 'The matcher took too long on this request. It will try again in the next run.',
  H003: "This idea's count field didn't save. We kept the count in HEADCOUNT; press Retry to write it again.",
  H004: 'No ideas found in the chosen projects. Pick the project where your ideas live, or change which issue types count as ideas.',
  H005: 'This link was undone. Counts are back to what they were.',
};

class HeadcountError extends Error {
  constructor(code, detail) {
    super(CODES[code]);
    this.code = code;
    this.detail = detail || null;
  }
}

/** The shape every resolver returns for a code. */
const failure = (code, detail) => ({ ok: false, code, message: CODES[code], detail: detail || null });

/** Turns a thrown error into a code response. Unknown errors become H001 only when Jira refused access. */
function toFailure(error) {
  if (error instanceof HeadcountError) return failure(error.code, error.detail);
  if (error && (error.status === 401 || error.status === 403 || error.status === 404)) return failure('H001', error.message);
  throw error;
}

module.exports = { CODES, HeadcountError, failure, toFailure };
