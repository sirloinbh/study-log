# #755 Make the README run steps work on a fresh checkout

Issue: https://github.com/sirloinbh/study-log/issues/755

## Why

Neither way of running the app in the README worked from this repository alone.

- `npm run dev`: the API refused to start, because neither `AUTH_INTERNAL_URL` nor `AUTH_DISABLED` was set, and no step created the tables.
- Docker: the two external networks, the shared sign-in, `OWNER_USER_ID` and the migrations were not mentioned. Without `OWNER_USER_ID` the API does not start, so the web container never serves.

## What changed

- `README.md`: the development run comes first, with the token for the packages, the migrations and the sign-in setting. The Docker run lists what it needs and the steps in order.
- `.env.example`: `AUTH_DISABLED=1` for the development run, `OWNER_USER_ID` and `ME_SUMMARY_TOKEN`. `compose.yaml` does not pass `AUTH_DISABLED` on, so a container always keeps the sign-in.
- `database/README.md`: the `app.owner_id` setting that migrations 049 and 050 need when rows exist.

## Tests

- `local-setup.test.ts`: the API may start with the values of `.env.example`, on this computer only, and `.env.example` names every variable `compose.yaml` reads. Both failed before the change.

Run locally: this test, lint, the backend typecheck and the standards check passed. The development steps were followed with an empty PostgreSQL 17 database and the values of `.env.example`: the migrations applied, the API started, and a textbook was saved. The rest of `npm run check` is left to CI because this PC is short of memory.

Not run: `npm run dev` itself with Vite, and the Docker steps. The Docker steps follow what `deploy/remote-deploy.sh` does.
