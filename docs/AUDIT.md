# Audit

Measured on this tree before editing. GitHub issues and pull requests are empty. The only behavior commit is `4b034bafb3fe8754d6accb686be2a9ae66cd6cb1`; private history was not imported.

## Speed

The interactive bottleneck was the task title. It lived in page state, so every character re-rendered fleet, shield, evaluation, and the incident drill. The field is now an uncontrolled input and is read on submit.

Same benchmark both times: 8 loops of 100 `fireEvent.change` calls, median per character.

| Path | Before | After | Ratio |
| --- | --- | --- | --- |
| Task keystroke | 2.525 ms | 0.033 ms | 76× |
| `createDemoStore` | 18.9 µs | 0.71 µs | 27× |

Store reads, scans, and the evaluation harness were already about 20–100 µs. They were not the bottleneck. A growing `createTask` loop of 8000 inserts cost 133 ms because each snapshot copies the task array; that stays, because the previous snapshot must keep its array. The production app chunk was 24 KB gzip inside about 670 KB of static JavaScript, almost all of it Next.js. The page weight was not the slow part.

76× is short of the 100× stretch. The leftover 0.033 ms is the DOM event.

## Lines

Tracked files except `package-lock.json`, counted with `git ls-tree` on `main` (827 lines). Application source is `app/`, `components/`, `lib/`, and `scripts/`.

| | main | after this audit |
| --- | ---: | ---: |
| Source lines | 300 | 308 |
| Test lines | 234 | 428 |
| Docs lines | 161 | 219 |
| Total, excluding the lockfile | 827 | 1087 |

Dead code that was safe to remove: the unread evaluation `detail` strings, the `.tool p` rule, the duplicate clock formatter, the unused `wide` and `observe-grid` classes, and the per-scan rebuild of checks that are constant. That is not half the program. The rest is the live UI, the four tools, and tests. Cutting it to hit a ratio would remove behavior. Correctness fixes added more source than the dead code removed, so source lines went up by 8.

## Tests

`tests/bugfix-properties.test.ts` locks the guards from `4b034ba`. One UI test locks the scan trend. The incident message test now expects the status the action requires.

## Invariants

| Invariant | Verdict |
| --- | --- |
| Every incident state × action pair follows ready → active → contained → resolved, and reset → ready. Illegal pairs throw, name the required status, and keep the same snapshot. | Proven. All 16 pairs, plus 40 random sequences. |
| Audit length stays in 1…8 and scan history length is min(3 + scans, 7). | Proven. `slice` bound, checked on those sequences and on 0…14 scans inside the random samples. |
| A scan's next time is the last time plus 86,400,000 ms. New scans score 100 with 0 findings, every check passes, and severity counts sum to the check count. | Proven. The scan adds that constant; checked on 24 timestamps. |
| A plain title from the safe word list appends one task and leaves the previous snapshot unchanged. A blocked term, markup, or an extra field throws and keeps the snapshot. | Proven for 30 generated titles, plus the fixed cases below. |
| `getSnapshot()` is stable until a successful write. Fresh stores share one frozen seed. A write replaces only that store's snapshot. Mutating a returned snapshot throws. | Proven. |
| A listener unsubscribed before the next write is not called. | Proven. |
| A priority brief returns at most 8 tasks, all of that priority. The scan tool rejects `target`, `url`, `host`, and `path` without writing. | Proven. |
| An empty history formats a report instead of throwing. Findings above zero say Attention. | Proven. |
| The 3-run trend is the newest score minus the score two entries back. | Proven for the seed (+17) and the first manual scan (+8). Was a counterexample: the UI was hardcoded to +17. |
| Blocked terms match a whole word plus an optional plural `s`. | Proven for production, token, passwords, and apikey. `tokenizer` and `secretary` are accepted. |
| `tokenized` is rejected. | Counterexample. `Note the tokenized pass` is accepted. The matcher is not a stemmer. |
| The header "Eval suite 5/5" equals the live harness result. | Counterexample. It is a string literal in `components/mission-control.tsx`. The panel next to it is the live count. Left as a label so the page root does not subscribe to a second store of eval state. |
| `createTask` is constant time. | Counterexample. Each call copies the task array. 8000 inserts took 133 ms. Left in place; one demo insert is ~20 µs, and the old snapshot has to keep its array. |

## Bugs

Fixed here: hardcoded +17 trend; substring block of `tokenizer` and `secretary`; `apikey` and `passwords` slipping the blocklist; aliased snapshot mutation; empty scan history throwing; a failed evaluation row using the green success style; incident errors that named an action which was itself illegal.

Still open: the literal header `5/5`, the `tokenized` stem, and the quadratic task copy. None of them show up in the demo's normal clicks.
