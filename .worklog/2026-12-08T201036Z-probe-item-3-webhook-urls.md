# Secret probe, item 3: webhook and service URLs

**Their words:** nothing new since the last entry. This is item 3 of the secret probe they pasted.

**What I did:**

- I wrote `tests/unit/webhook-urls.test.js` first: 2 of 3 tests failed; the third, that ordinary URLs stay, passed before and after.
- Slack, Discord and Teams webhook URLs are now removed as a whole wherever they stand. Any other URL with a part of twenty or more mixed letters and digits in its path or query is removed as a whole when the sentence is about a secret. Punctuation that ends the sentence after the URL stays.
- Kept as written, also in a sentence about a secret: a link to Slack's webhook guide, a pull request link, a login page URL with a `next=` parameter, a docs URL with a year in it.
- Probe 8 now passes in the ten-probe test, including the step where Claude repeats the URL in words of its own.
- Fast suite: 212 pass, 0 fail, 3 not yet (probes 1, 2 and 6, which wait for item 4). `./check`: All good. Over-scrub check on 1,685 lines of ordinary text: five lines changed, all of which quote a secret as an example.

**Files changed:**

- `solution/lib/scrub.js`, `solution/NOTES.md`
- `tests/unit/webhook-urls.test.js` (new), `tests/unit/ten-secrets.test.js`
- this work-log entry

**Where it stands:** item 3 done and committed. Items 4 and 5 are next.
