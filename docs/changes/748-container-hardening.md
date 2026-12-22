# #748 Harden the study-log containers

Issue: https://github.com/sirloinbh/study-log/issues/748 (card: sirloinbh/shared-security#32, pilot)

## Changes

`compose.yaml`: api and web run with a read-only root filesystem (tmpfs for `/tmp`; web also `/var/cache/nginx` and `/run`), `cap_drop: [ALL]` (web adds CHOWN, SETUID, SETGID, NET_BIND_SERVICE; db adds CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID) and `no-new-privileges` on db, api and web. Postgres keeps a writable root filesystem. The api writes no files (exercise files go to S3).

## Verification

- `docker compose config` is checked in CI's docker build; the runtime checks are on the server after the deploy: `docker inspect`, health 200, logs for 10 minutes, one backup run.

## Rollback

Revert the commit and redeploy (`git revert`, autodeploy), or remove the keys from `compose.yaml` and run `bash deploy/remote-deploy.sh`.
