# Secret probe, item 1: secrets inside `.env` values

**Their words:**

> [pasted: an independent probe of commit `3a1e9ec` with ten new secret wordings, five of which were still kept (in rule files, ids, file names and `INDEX.md`); five items to fix in order (secrets inside `.env` URL values; secret context anywhere in a sentence; webhook and service URLs; a last check in `safeWrite()`; a third blind round, secrets only), a commit after each with a one-line note, then all fast tests, the slow suite once and `./check`; about 110 lines]

**What I did:**

- First I reproduced the probe as a test, `tests/unit/ten-secrets.test.js`: each of the ten prompts in a fresh project with their `.env`, through the prompt hook, the end of the turn, Claude completing the record (once in the user's words and once reworded without the telling word), and a new session; then the whole project folder with file names and the session temp folder are searched. Result before any fix: probes 1, 2, 6, 7 and 8 failed and 3, 4, 5, 9 and 10 passed, exactly as they reported. The made-up secrets are assembled from pieces, so no file in the repo holds one.
- Item 1: every value in `.env` and in the process's environment is now also taken apart. The password in a URL of the form scheme, `://`, `user:pass`, `@host`, the key of a DSN, the value of a secret-named query parameter of a URL, and the second half of a bare `user:pass` pair are known secrets on their own, also in percent-decoded form. `tests/unit/env-url-parts.test.js` failed 2 of 2 before and passes now; probe 7 passes.
- Two places where I did less than the item literally says, on purpose:
  - the user name is removed when it is longer than three characters, as asked, but not when it is an everyday account name (admin, root, app, postgres and the like): removing "admin" from every sentence would break "Log in with the admin account only through SSO", which the same message says must be kept;
  - the bare `user:pass` rule applies to `.env` files, and to the environment only under a name that says so (AUTH, CRED, LOGIN, BASIC). Applied to every environment variable it took a timestamp and a list of flags on this machine for credentials and broke three existing tests.
- Probes 1, 2, 6 and 8 are marked "not yet" in the test until items 2 and 3 land, so the suite shows them without counting them as failures.
- Fast suite: 205 pass, 0 fail, 4 not yet. `./check`: no FAIL.

**Files changed:**

- `solution/lib/scrub.js`, `solution/NOTES.md`
- `tests/unit/ten-secrets.test.js`, `tests/unit/env-url-parts.test.js` (new)
- this work-log entry

**Where it stands:** item 1 done and committed. Items 2 to 5 are next.
