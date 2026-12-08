# Secret probe: an over-scrub found in review before the closing run

**Their words:** nothing new since the last entry.

**What I did:**

- I ran the slow suite once on `e3e609d` (frozen copy, `sonnet`): 7 of 7 passed. That run no longer counts as the closing run, because of what follows.
- Before closing I asked the advisor for a review. It pointed out that the words I had made triggers in the third and fourth blind rounds ("typed", "entered", "key in", "dial", "unlocked") are everyday words in programming. I checked: "Always pass a typed Uint8Array to the encoder." lost `Uint8Array`, "The primary key in users_v2 is the account id." lost `users_v2`. I then wrote 57 ordinary rules about auth code to trip the scrubber; on `e3e609d` 21 of them lost a name.
- I fixed it by kind, with tests that failed first (`tests/unit/secret-by-shape.test.js`, the new cases failing on `e3e609d` and passing after):
  - "typed", "entered", "keyed in", "punched in", "dialled" count only where a person did it ("I typed", "you punch in", or the verb at the start of the sentence or clause); "unlocks" only with what it unlocks with;
  - in a sentence about a secret, a class name that ends in a word code uses (`Lock2Manager`, `Stripe2Verifier`), the name of an algorithm after "use ... for" (`RS256`, `Ed25519`) and a key pattern with placeholders (`sess:{userId}:{deviceId}`) are not values;
  - more names that take a number (`Uint8Array`, `Int32Array`, `I18nProvider`).
- Now 2 of the 57 still change (an example value after `?token=`, and a CamelCase name after "we keyed in"); both are in `docs/limits.md`. A password of two words and a number (`Velvet77Moon`) still goes; there is a test for that.
- The five blind sets on secrets score the same as before this fix (kept 0, 0, 1, 2, 4; damaged 0, 0, 0, 0, 1). Fast suite: 244 pass, 0 fail. `./check`: All good.
- I measured the hooks on a project with 100 rules with the final scrubber: 26 to 143 ms each.
- README: only the count of fast tests changed (240 to 244).

**Files changed:**

- `solution/lib/scrub.js`, `solution/NOTES.md`
- `tests/unit/secret-by-shape.test.js`
- `README.md`, `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** fixed and committed. Not finished: the slow suite has to run once more, on this commit.
