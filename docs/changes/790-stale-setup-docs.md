# #790 Correct the project skills and the stale setup documents

Issue: https://github.com/sirloinbh/study-log/issues/790

## Why

Agents follow the project skills, and these still described the first setup: Playwright as not installed, no login, and a handover document of another app as the reference. The README files of the backend and the frontend named separate deployment repositories that no longer exist.

## What changed

- `study-log-testing`: names the Playwright specs in `e2e/` and how they run.
- `study-log-foundation`: refers to `README.md`, `CONTRIBUTING.md` and `database/README.md`, and says where the sign-in applies.
- `study-log-implementation`: no longer mentions a subtree sync script, which is not in the repository.
- `docs/project-setup.md`: marked as historical at the top, with links to the current documents. It is kept because six change records and a daily log refer to it.
- `backend/README.md`, `frontend/README.md`: say what the folder is and where the instructions are.
- `AGENTS.project.md`: says where the sign-in applies. `AGENTS.md` still says "no login"; that line comes from the central registry, so it is raised there: https://github.com/sirloinbh/project-standards/issues/1882.

## Verification

`npm run skills:sync`, `npm run test:skills`, the format check of the changed files, the standards check and a check that every relative link in them exists passed. No app code changed, so no app test was added.

## Follow-up

The standards sync in PR #830 corrected the "no login" line of `AGENTS.md`, so `AGENTS.project.md` no longer quotes it. It says only what differs here: the owner alone is let in until the database role is subject to row-level security. Only text changed; the format and standards checks passed.
