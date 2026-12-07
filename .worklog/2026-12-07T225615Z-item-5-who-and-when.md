# Review item 5: who said it, and when

- **Their words:**

  (No new message. This continues the review list; item 5 is "Better who and when".)

- **What I did:**
  - I wrote `tests/unit/who-when.test.js` and ran it before changing code: 3 of 3 failed.
  - A rule from the user is now recorded with the name git has: `said_by: "user (Jane Doe, per git config)"`. Without a name in git it stays `user`.
  - The date is now the moment in UTC, to the minute, for example `2026-12-07T21:40Z`. Lessons carry it too.
  - Both are in the generated line, which now ends in square brackets with who and when, and in the record's readable text, the session summary and the reason for a deny.
  - After the fix: 3 of 3. Eight older tests expected the old line ending or a date without a time; I changed those expectations, which is a change of format and not of behaviour. The fast suite: 110 of 110.
  - The tests now run without the git identity of whoever runs them, so a name only appears when a test sets one. The real-session tests use a made-up name.
  - While doing this I noticed that the job 1 real-session test compared the record's day with the local day. Records are stamped in UTC, so that test would have failed around midnight. It now uses the UTC day.
  - The job 1 scenario passed with real sessions: the third session said who decided it and when.
  - One commit, `2ec3cbb`. The full slow suite is running three times on a frozen copy of it (sonnet). It has not finished as I write this, so there is no result for it here.

- **Files changed:**
  - `solution/lib/project.js`, `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/lib/lessons.js`
  - `solution/lib/events/user-prompt-submit.js`, `solution/lib/events/session-start.js`
  - `tests/unit/who-when.test.js` (new); `tests/unit/` `clean`, `flow`, `record`, `lessons`, `recorder` tests (expected format)
  - `tests/helpers/run-hook.js`, `tests/helpers/claude.js`
  - `tests/e2e/job1-remember.test.js`, `tests/e2e/jobs236-billing.test.js`, `tests/e2e/job2-stale.test.js`
  - this entry

- **Where it stands:** Items 0 to 5 are done, apart from the milestone run still going. Items 6 and 7 and the extensions are not started. Not finished.
