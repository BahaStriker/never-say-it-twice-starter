# Review item 3: wording recall and guessing the why

- **Their words:**

  (No new message. This continues the review list; item 3 is "Wording recall: one miss, and the 'why' is never guessed".)

- **What I did:**
  - A correction first. In the previous entry I wrote that the three-tries run on item 1 had finished 21 of 21. When I wrote that, only tries 1 and 3 had finished (7 of 7 each); try 2 was still running. It has finished since: 7 of 7. So the figure is right, 21 of 21 on a frozen copy of `b926fed` with sonnet, but I stated it before I had seen it.
  - I added four tests to `tests/unit/wording.test.js` and ran them before changing code: all four failed.
  - I added the markers they listed and treated "here" by context. "moment is deprecated here, prefer date-fns." is now written down by the hook.
  - I wrote the guess for the why. It reads "because", "since", "due to", "so that", takes the part before "so" when what follows is an instruction, and with no such word takes the clause that states something next to one that instructs. When there is no reason, the record says "not stated by the user".
  - After the fix: 10 of 10 in that file, 105 of 105 in the fast suite.
  - Corpus result on the current code: of their 18 R sentences, 15 are written down by the hook and 3 are shown to Claude, none is missed. Of all 24 R: 18 written, 6 shown. Of the 12 N: none written, 1 shown.
  - I did not tune to their sentences one by one: each change is a marker or a rule of structure. Whether that generalises is only shown by the lists I held out earlier (`tests/phrasing`), which still pass.
  - One commit, pushed.

- **Files changed:**
  - `solution/lib/detect.js`, `solution/lib/context.js`, `solution/lib/events/user-prompt-submit.js`
  - `tests/unit/wording.test.js`
  - this entry

- **Where it stands:** Items 0 to 3 are done. Items 4 to 7 and the extensions are not started. Not finished.
