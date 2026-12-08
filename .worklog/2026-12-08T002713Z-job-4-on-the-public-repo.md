# Job 4 on the public Python repo

**Their words:**

> Yes, install and run

Then, while I was working on that:

> [pasted: a second review with eight improvements to build in order (short CLAUDE.md on a long project, an INDEX.md of everything kept, cleaner lessons, slash commands for a person, `nsit check` and a git hook, team memory through git, a README that sells the project, a small fix to the hygiene test), each with a test that shows the problem first and the fix after, then three slow runs on both models; about 110 lines]

**What I did:**

- I installed the public repo's dependencies in my scratch clone (`uv sync --frozen`) and played job 4 there through `./try-plugin`. It worked, but showed two faults: the lesson kept was about the one test file, and a line was added to `CLAUDE.md` although the repo's `AGENTS.md` already says how tests are run.
- Before fixing those I read the repo's `AGENTS.md` against the fix I had planned and found a third, worse fault waiting behind it: a lesson that reads "use `uv run --frozen pytest`, not `pytest`" would have counted every written line that names pytest as outdated (`uv run --python 3.11 pytest`, `coverage run -m pytest`, `pytest.ini`) and rewritten or replaced it. I asked the advisor model to review the plan; it confirmed that order and added checks (a path that is the program itself, two failures and one fix, the `.venv` folder).
- Four fixes, each with a test that failed first and passes now, one commit each:
  - `d5f7681` a lesson that only changes how a command is started leaves other lines alone, and corrects a line where it stands instead of taking its place;
  - `04f5dda` a lesson is about the command, not the file: `uv run`, `poetry run`, `bundle exec` and the like count as ways of starting a command, shared trailing paths and options are left out, and two failed ways plus one fix make one lesson;
  - `f93757a` a lesson the project's own instructions already state is not written out a second time;
  - `c7f9cb1` folders of a virtual environment or tool cache are never a rule's scope.
- I replayed job 4 on the clone on the new code: `pytest ...` failed, `uv run --frozen pytest ...` worked, the hook kept "Use `uv run --frozen pytest`, not `pytest`." by itself, `CLAUDE.md` and `AGENTS.md` were unchanged, and a second session's first test command was the working one. I did not make a real session try the bare `pytest` in session two; that the bare command is stopped is shown by the fast tests only.
- I corrected the README passage that said job 4 was not run on the public repo.
- Fast suite: 134 tests pass. The slow suite has not been rerun on these commits yet; that comes after the second review's items.

**Files changed:**

- `solution/lib/supersede.js`, `solution/lib/generate.js`, `solution/lib/lessons.js`, `solution/lib/detect.js`, `solution/lib/events/post-tool-use.js`
- `tests/unit/clean.test.js`, `tests/unit/lesson-chains.test.js`, `tests/unit/scope.test.js`
- `README.md`
- `.worklog/2026-12-08T002713Z-job-4-on-the-public-repo.md`

**Where it stands:** job 4 on the public repo is done. The second review's eight items are not started; I am taking them in order next.
