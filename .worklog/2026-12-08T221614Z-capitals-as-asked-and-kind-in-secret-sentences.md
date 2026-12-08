# Two corrections to this reply's own changes, then pushed

**Their words:** nothing new since the last entry.

**What I did:**

- After committing and pushing the leak fix and the lowercase attempt, I asked the advisor for a review. It found two faults in what I had just done. I checked both and they were real.
- First: the person asked for "an underscore token with capitals and a digit". I had left words written all in capitals alone, on my own judgement, and their passphrase in capitals was kept. I applied the rule as written: such a word goes in a sentence about a secret unless the project has that exact word. So that the names of variables survive, a name counts as known where the code reads it, where a config refers to it (`$NAME`, `env.NAME`, on any line), and on the left of "=" in the project's env files (only the names are read); and a word written as a reference (`$NAME`, `${NAME}`, `NAME=`) is a name. Test failing before, passing after.
- Second: my "name said with its kind" change kept a lowercase passphrase written like a test name inside a sentence about a login ("the staging login is admin with test_..."). The kind makes no name any more in a sentence that speaks of a secret or of something a person typed. Test failing before, passing after.
- I also added to the test of the reported sentence the step in which the rule is recorded again in other words through `precedent record`; it passed as it was.
- Measured again: secrets kept on the seven blind sets 0, 0, 0, 1, 2, 0, 2 (unchanged); ordinary sentences damaged 0, 0, 0, 1, 1, 2, 7 (set 4 went back from 0 to 1: a test name in a sentence about a token). The capitals rule with no project to ask changes 1 line of 2,012 of ordinary text, none of 57 ordinary rules about auth code, none of 120,046 lines of a real project.
- Fast suite: 270 pass, 0 fail. Slow suite once on a frozen copy of `b68fc44` (`sonnet`): 7 of 7. `./check`: All good.
- README, `docs/evidence.md`, `docs/limits.md` and NOTES 72 and 73 now say what is true of the final code.
- Earlier in this reply I corrected the previous work-log entry once (the quoted address and passphrase), and said so in it. I did not touch it again.
- Pushed, and checked that the remote is at the same commit.

**Files changed:**

- `solution/lib/scrub.js`, `solution/NOTES.md`
- `tests/unit/underscore-values.test.js`, `tests/unit/names-said-with-their-kind.test.js`, `tests/unit/blind-secrets.test.js`
- `README.md`, `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** done and pushed. The reported leak is fixed as asked, capitals included. The attempt at the lowercase rule's cost lowers it and does not remove it: on a fresh set, 7 of 10 ordinary sentences still lost a name in a project that had none of the names, and 2 of 20 passphrases made only of everyday tech words were kept. Still their decision: keep the lowercase rule or go back to the code before it.
