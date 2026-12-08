# Second review, item 8: the hygiene test outside a git checkout

**Their words:** nothing new since the last entry. This is item 8 of the second review they pasted ("Small fix"). I took it before item 7 because the README (item 7) describes everything else and so comes last.

**What I did:**

- Before: I ran the fast suite in an unpacked copy of the repo that is not a git checkout. 148 of 149 passed; `tests/unit/repo-hygiene.test.js` failed with "fatal: not a git repository".
- I made that test ask git first. When the copy is not a git checkout of this repo, the test is skipped with the message "this copy is not a git checkout, so there are no committed files to look at; run the tests from a clone to check this".
- After: in a plain copy, 148 pass, 0 fail, 1 skipped with that message. In the checkout, 149 pass and nothing is skipped.

**Files changed:**

- `tests/unit/repo-hygiene.test.js`
- this work-log entry

**Where it stands:** item 8 done. Next: the two extensions they asked for (reverted lines at session start; a new rule that contradicts an active one), then the README, then the final slow runs.
