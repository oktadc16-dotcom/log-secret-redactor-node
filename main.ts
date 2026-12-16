// Fastest log secret redactor: mask API keys, emails and card numbers.
//
// The three replacements run in the brief's order, each on the text the
// previous one produced:
//   1. /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g            -> [KEY]
//   2. /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g -> [EMAIL]
//   3. /\b(?:\d{4}[- ]?){3}\d{4}\b/g                -> [CARD]
//
// Speed notes:
// - The file is read and written as latin1, so every byte is one character
//   and non-ASCII bytes pass through untouched. Every character the three
//   patterns can match is ASCII, and a latin1 character above 127 is a
//   non-word character for \b exactly like the decoded UTF-8 character, so
//   the matches (and therefore the output bytes) are the same as working
//   on the decoded text, without paying for UTF-8 decode/encode.
// - Keys and cards are plain regex replaces, with the patterns written in
//   the form the engine runs fastest: [-\w] for [A-Za-z0-9_-], and each
//   card digit spelled out (\d\d\d\d instead of \d{4}). Both forms match
//   exactly the same text as the brief's patterns.
// - Emails are the expensive pass for a plain regex: its local part makes
//   the engine backtrack over almost every word in the log. Instead each
//   '@' is located with indexOf (a native substring search), the local
//   part is the maximal run of local-part characters ending at that '@'
//   (never reaching back into a match already taken), and the domain part
//   of the pattern, anchored with the sticky flag at the '@', decides the
//   match and its end. For a given '@' a shorter local part would face the
//   same domain, so one attempt per '@' finds exactly what the leftmost
//   regex search would; after a match the search resumes right after it,
//   and after a failure at the next '@'.
// - Output is built by concatenation, which V8 keeps as a rope until the
//   next pass (or the write) flattens it, avoiding an array of slices.
// - require() instead of import: in a .ts entry it cuts Node's startup CPU.
// - The output is written synchronously, so the program exits as soon as
//   it is done instead of paying Node's teardown CPU.

const fs = require('fs');

// Characters allowed in an email local part: [A-Za-z0-9._%+-]
const LOCAL = new Uint8Array(128);
for (let i = 48; i < 58; i++) LOCAL[i] = 1; // 0-9
for (let i = 65; i < 91; i++) LOCAL[i] = 1; // A-Z
for (let i = 97; i < 123; i++) LOCAL[i] = 1; // a-z
LOCAL[46] = 1; // .
LOCAL[95] = 1; // _
LOCAL[37] = 1; // %
LOCAL[43] = 1; // +
LOCAL[45] = 1; // -

const KEY = /(?:sk|pk|mfk)_[-\w]{12,}/g;
const DOMAIN_AT = /@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/y;
const CARD = /\b\d\d\d\d[ -]?\d\d\d\d[ -]?\d\d\d\d[ -]?\d\d\d\d\b/g;

function redactEmails(s) {
  let at = s.indexOf('@');
  if (at < 0) return s;
  let out = '';
  let last = 0;
  while (at >= 0) {
    let start = at;
    while (start > last && LOCAL[s.charCodeAt(start - 1)]) start--;
    let end = -1;
    if (start < at) {
      DOMAIN_AT.lastIndex = at;
      if (DOMAIN_AT.test(s)) end = DOMAIN_AT.lastIndex;
    }
    if (end >= 0) {
      out += s.slice(last, start) + '[EMAIL]';
      last = end;
      at = s.indexOf('@', end);
    } else {
      at = s.indexOf('@', at + 1);
    }
  }
  if (last === 0) return s;
  return out + s.slice(last);
}

const name = fs.readdirSync('/input')[0];
let text = fs.readFileSync('/input/' + name, 'latin1');
text = text.replace(KEY, '[KEY]');
text = redactEmails(text);
text = text.replace(CARD, '[CARD]');
fs.writeFileSync('/output/' + name.slice(0, -2) + 'out', text, 'latin1');
process.exit(0);
