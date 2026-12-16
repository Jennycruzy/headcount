#!/usr/bin/env bash
# Checks the staged diff (and, with --message FILE, a commit message) for things that must not be committed.
set -u
cd "$(git rev-parse --show-toplevel)"
fail=0
msg_file=""
[ "${1:-}" = "--message" ] && msg_file="${2:-}"

# Text files that carry words readers see (data files are excluded from the word list).
added=$(git diff --cached --no-color -U0 --diff-filter=AM -- . ':(exclude)package-lock.json' ':(exclude)scripts/check-repo.sh' ':(exclude).gitignore' ':(exclude)app/sample/*' ':(exclude)evidence/sets/*' ':(exclude)evidence/results.json' ':(exclude)evidence/selftest.json' | grep -E '^\+[^+]' || true)
added_prose=$(git diff --cached --no-color -U0 --diff-filter=AM -- '*.md' '*.tsx' '*.ts' '*.html' 'manifest.yml' ':(exclude)evidence/sets/*' ':(exclude)evidence/results.json' ':(exclude)evidence/selftest.json' ':(exclude)app/sample/*' | grep -E '^\+[^+]' || true)

check() { # label, pattern, text
  local hit
  hit=$(printf '%s\n' "$3" | grep -E -i -- "$2" | head -5 || true)
  if [ -n "$hit" ]; then echo "check-repo: $1"; printf '%s\n' "$hit" | cut -c1-160; fail=1; fi
}
check_case() { # case-sensitive
  local hit
  hit=$(printf '%s\n' "$3" | grep -E -- "$2" | head -5 || true)
  if [ -n "$hit" ]; then echo "check-repo: $1"; printf '%s\n' "$hit" | cut -c1-160; fail=1; fi
}

for text in "$added" "$( [ -n "$msg_file" ] && cat "$msg_file" || true)"; do
  [ -z "$text" ] && continue
  check 'AI attribution' 'co-authored-by|generated with|claude|anthropic|chatgpt|openai|copilot|\bAI[- ]?(generated|assisted|written)' "$text"
  check_case 'internal label' '(\bG[0-9]+\b|\bv0\.[0-9]|\bP[0-9]{1,2}\b)' "$text"
  check 'month-day date' '\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* [0-9]{1,2}\b|\b[0-9]{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b' "$text"
  check_case 'internal doc word' '\bSPEC\b|HANDOFF|[a-z]+-private/' "$text"
  check_case 'secret pattern' 'ATATT|ghp_[A-Za-z0-9]|github_pat_|AKIA[0-9A-Z]{12}|BEGIN (RSA |EC )?PRIVATE KEY' "$text"
done
check 'word rule' '\b(insights?|signals?|leverag(e|es|ing)|seamless(ly)?|ai-powered|revolutioni[sz]e)\b' "$added_prose"
check 'word rule (first screens)' '\bduplicates?\b' "$(git diff --cached --no-color -U0 --diff-filter=AM -- 'README.md' | grep -E '^\+[^+]' || true)"
check 'unfinished wording' '\b(todo|coming soon|not yet|planned|wip|stretch goal|fixme)\b' "$(git diff --cached --no-color -U0 --diff-filter=AM -- '*.md' '*.tsx' | grep -E '^\+[^+]' || true)"

# Files that must never be staged.
bad=$(git diff --cached --name-only | grep -E '(^|/)(SPEC|HANDOFF)|-private|(^|/)keys/|\.env|\.pem$|generated/' || true)
if [ -n "$bad" ]; then echo "check-repo: file must not be committed:"; echo "$bad"; fail=1; fi

# Texts copied from the public tracker must stay out: only evidence sets and sample may be data files.
big=$(git diff --cached --numstat | awk '$1>40000{print $3}' | grep -v -E 'package-lock.json|app/sample/snapshot.json|evidence/sets/|evidence/results.json|evidence/selftest.json' || true)
if [ -n "$big" ]; then echo "check-repo: unexpectedly large files:"; echo "$big"; fail=1; fi

# Identity.
name=$(git config user.name); email=$(git config user.email)
if [ "$name" != "jennycruzy" ] || [ "$email" != "103373316+Jennycruzy@users.noreply.github.com" ]; then echo "check-repo: git identity is $name <$email>"; fail=1; fi

[ "$fail" = 0 ] && echo "check-repo: clean"
exit "$fail"
