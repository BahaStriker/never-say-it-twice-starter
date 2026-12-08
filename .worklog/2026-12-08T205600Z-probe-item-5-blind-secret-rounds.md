# Secret probe, item 5: blind rounds on secrets

**Their words:**

> The context window filled up while you were working, so the conversation was compacted. Please continue from where you left off.

Nothing else new. This is item 5 of the secret probe they pasted ("A third blind round, secrets only").

**What I did:**

- I started a fresh subagent with no access to files and gave it only a description of the task: 30 prompts in which developers mention made-up secrets the way people really do, plus ordinary sentences with numbers, paths and names. I kept its set as written (`tests/phrasing/blind-secrets-1.txt`: 19 with a secret, 11 ordinary). In these files "(at)" stands for the "@" of a URL with credentials, because `./check` would otherwise take the made-up credentials for real ones.
- I wrote `tests/phrasing/blind-secrets.js`. It plays each secret prompt through the prompt hook, the end of the turn and a new session in a fresh project, then searches every file, file name, the temp state and what the hooks said. It also asks whether the scrubber alone removes the secret, and whether it changes any ordinary sentence.
- Set 1 as first met: secrets kept 6 of 19 (scrubber alone would not remove 7), ordinary damaged 0 of 11. Fixed by kind (other languages, "logged into", a value typed at a prompt): `tests/unit/secret-languages.test.js`, commit `7a373be`.
- A second fresh subagent wrote set 2. As first met, on code changed only for set 1: kept 4 of 20 (scrubber alone 5), damaged 2 of 10. So the confirming set did not confirm. Fixed by kind (secrets in URLs and pasted commands, codes in groups, two names taken for values): `tests/unit/secret-shapes.test.js`, commit `569c6d3`.
- Because it had not confirmed, I asked a third fresh subagent for a set that is hard on purpose. As first met: kept 6 of 20 (scrubber alone 8), damaged 0 of 10. Fixed by kind (a value that "gets you into" something, what was typed or dialled, password flags of everyday tools, a value in a link's fragment, a named auth header): `tests/unit/secret-access.test.js`, 5 of 6 failing before and 6 of 6 passing after, commit `091eff6`.
- A fourth fresh subagent, same hard brief without example wordings. As first met: kept 5 of 20 (scrubber alone 8), damaged 2 of 10. Four sets, four writers, 4 to 6 kept each time. I asked the advisor, which said to stop adding wordings and to try removing secret-shaped words everywhere, with no trigger word. I built that: a generated token, a password with a symbol in it, a run of 18 or more hex characters, a generated part of a link now go wherever they stand. I also fixed three over-scrubs by kind (links in a sentence about a secret, "pin" as a verb, a branch named `fix/login-...` before `host:port`; the last one my own new test found). `tests/unit/secret-by-shape.test.js`: 3 of 3 failing on `091eff6`, passing after. Commit `2445b4a`.
- A fifth fresh subagent wrote a last set, for measuring only. Scored once on `2445b4a`: kept 5 of 20 (scrubber alone 6), damaged 1 of 10 (a full 40-character commit id, which goes like any long hex run). Afterwards I fixed one kind it showed, with a test that failed first (a code in groups of mixed case, as an invite link has it). Set 5 now: 4 kept, 1 damaged. I did not start a sixth set.
- Where the sets stand now: kept 0, 0, 1, 2, 4; damaged 0, 0, 0, 0, 1. `tests/unit/blind-secrets.test.js` pins these numbers, and checks that what is still kept in sets 3 and 4 is only the one stated kind.
- What I did not fix, on purpose: a passphrase written all in lower case (`word-word-41-word`; five across sets 3 to 5). By shape it is a branch or a host name; I counted 23 ordinary names of that shape in this repo's docs and test sets. Their rule for item 2 says to keep all-lowercase identifiers. The one way to catch these is to remove such a word unless the project's files or branches contain its parts. I did not build that; it is their decision, and I am asking them.
- Sets 1 and 2 had five characters that the hand-over from the subagent had escaped ("&amp;", "&gt;"); I put back what the writers wrote. Scores did not change. In set 5 I removed one trailing tab.
- I had left the count of fast tests in the README at 197. It is 240 now, and I corrected it in the two places it stands, although they asked for no other README change. Apart from that the README changed only in the Secrets section and by one row in the results table.
- Over-scrub check on 1,829 lines of ordinary text: 11 lines changed, all of which describe or quote a secret as an example.
- Fast suite: 240 pass, 0 fail. `./check`: All good.

**Files changed:**

- `solution/lib/scrub.js`, `solution/NOTES.md`
- `tests/phrasing/blind-secrets-1.txt` to `blind-secrets-5.txt`, `tests/phrasing/blind-secrets.js`
- `tests/unit/blind-secrets.test.js`, `secret-languages.test.js`, `secret-shapes.test.js`, `secret-access.test.js`, `secret-by-shape.test.js`
- `README.md`, `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** item 5 is done as far as fixing by kind goes, and not done in the sense they hoped for: a fresh hard set still finds about 5 secrets in 20, and the README and `docs/evidence.md` say so. Still to do in this round: the closing run (all fast tests, the slow suite once, `./check`).
