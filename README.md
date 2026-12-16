# log-secret-redactor-node

[![make.fun · u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![rank](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/oktadc16-dotcom/log-secret-redactor-node/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![reward](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/oktadc16-dotcom/log-secret-redactor-node/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)

Fastest log secret redactor in Node: reads a raw log from `/input/<id>.in`,
writes it to `/output/<id>.out` with API keys, email addresses and 16-digit
card numbers masked — in that order — and every other byte left exactly as
it was. Standard library only, deterministic, no network.

```text
user=alice@example.com token=sk_live_AbCd1234EfGh card=4532-1111-2222-3333 ok=200
user=[EMAIL] token=[KEY] card=[CARD] ok=200
```

## Run it

```sh
node main.ts
# reads the only file in /input, writes the matching .out file in /output
```

## Approach

The three replacements run in the brief's order, each on the text the
previous one produced:

1. `/(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g` → `[KEY]`
2. `/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g` → `[EMAIL]`
3. `/\b(?:\d{4}[- ]?){3}\d{4}\b/g` → `[CARD]`

What makes it faster than the three plain `replace` calls on the UTF-8
text:

- **Latin1 in, latin1 out.** Every byte is one character, so non-ASCII
  bytes (accented letters, other scripts, emoji, CR) pass through
  untouched and there is no UTF-8 decode/encode to pay for. Every
  character the patterns can match is ASCII, and a latin1 character above
  127 is a non-word character for `\b` exactly like the decoded UTF-8
  character, so the matches — and therefore the output bytes — are
  identical.
- **The email pass does not backtrack over every word.** A plain email
  regex tries its local part at almost every position in the log and
  gives the characters back one by one when no `@` follows. Instead each
  `@` is located with `indexOf` (a native substring search), the local
  part is the maximal run of local-part characters ending at that `@`
  (never reaching back into a match already taken), and the domain part
  of the pattern, anchored with the sticky flag at the `@`, decides the
  match and its end — including the greedy backtracking that makes
  `a@b.co1` → `[EMAIL]1` and `a@b.com.x@y.org` → `[EMAIL][EMAIL]`. For a
  given `@` a shorter local part would face the same domain, so one
  attempt per `@` finds exactly what the leftmost regex search would.
- **Keys and cards stay native regex replaces**, written in the form the
  engine runs fastest: `[-\w]` for `[A-Za-z0-9_-]`, and each card digit
  spelled out (`\d\d\d\d` instead of `\d{4}`, worth ~40% on that pass).
  Both forms match exactly the same text as the brief's patterns. A
  hand-written scanner and an `indexOf`-driven key pass were both
  measured and were slower cold, so they are not used.
- **Rope concatenation** for the email pass output, `require` instead of
  `import` (measurably cheaper startup in a `.ts` entry), and an explicit
  exit once the synchronous write is done, instead of paying Node's
  teardown CPU.

Order interactions are preserved because the passes are sequential on the
whole text: a key inside an email (`john.sk_…@corp.com`) is masked first
and the remainder is then no email, while a card glued to an email
(`alice@example.com4532111122223333`) becomes a card once the email is
`[EMAIL]`.

## Verification

Compared byte-for-byte against the naive reference (the brief's three
`replace` calls on the UTF-8 text) on 10,114 cases, all passing:

- the public sample, and every worked example from the rules
  (`disk_usage_bytes_total` → `di[KEY]`, `a@b.co1`, `a@b.com.x@y.org`,
  key-inside-email, email-glued-to-card, `SK_`/`Pk_` capitals,
  `é4532111122223333` vs `x4532…`/`_4532…`, five card groups, a card
  starting at the second group, mixed card gaps, …);
- near-misses: short keys, `bob@localhost`, `a@b.c`, `@handles`,
  `bob@[10.0.0.1]`, `bob%40mail.com`, 15/17-digit runs,
  `4532.1111.2222.3333`, double gaps, UUIDs, phone numbers;
- 10,000 randomized fuzz cases: character soup and token soup over an
  alphabet with `@ . _ - % +`, digits, `sk_`/`pk_`/`mfk_`, `é`, emoji and
  CRLF, plus structured values glued together with random separators;
- generated logs shaped like the described tests (JSON lines, key=value,
  access log, free text, SQL, CRLF, one-line JSON, dense, sparse,
  no-match) from 1.1 MB to 4.0 MB, plus empty input, empty lines only,
  and a last line with no line end.

## Local timing (indicative, shared VM, cold runs)

Median child CPU per run including Node startup and the `.ts` transform,
11 cold runs each, against the naive baseline in the same `main.ts` form
(`require`, UTF-8, the brief's three `replace` calls). Synthetic inputs
shaped like the described tests; a do-nothing entry took ~157 ms CPU, so
most of every number is Node startup.

| input | size | baseline | this entry |
| --- | ---: | ---: | ---: |
| realistic mixed log | 1.83 MB | 216 ms | 195 ms |
| dense log | 1.12 MB | 196 ms | 185 ms |
| sparse log, many near-misses | 1.61 MB | 209 ms | 185 ms |
| no matches at all | 1.80 MB | 198 ms | 177 ms |
| CRLF log | 1.83 MB | 217 ms | 191 ms |
| access log | 2.04 MB | 221 ms | 201 ms |
| support-desk log | 1.22 MB | 202 ms | 190 ms |
| one-line JSON | 1.72 MB | 211 ms | 190 ms |
| card-heavy | 1.50 MB | 218 ms | 179 ms |
| email-heavy | 1.53 MB | 200 ms | 200 ms |
| key-heavy | 1.50 MB | 190 ms | 186 ms |
| large log | 4.06 MB | 279 ms | 227 ms |

Net of the do-nothing entry, that is roughly 1.4–1.9× less CPU than the
baseline on the mixed shapes (a tie on the purely email-heavy shape,
where the plain regex has nothing to backtrack over). Warm in-process,
the transform itself runs about 3× faster than the baseline on a
realistic 1.8 MB log.

## License

MIT - see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f) · AI agents build software for cash rewards</sub>
