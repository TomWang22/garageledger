# Backup, wake, and local account recovery

Accepted personal stack: **UI 5191 · API 8791 · Postgres 5556**. Never 5545 (retired Compose) or 5544 (Auction ETL). This is one database, not an 11-port dump.

```sh
make boot                         # wake Colima/DB/UI/API if any isolated port is dead
make status
make backup                       # read-only dump of 5556 → ~/GarageLedger-Backups/pg-5556-<ts>/
# Destructive restore of that dump onto 5556 only:
# GL_RESTORE_CONFIRM=restore-5556 make restore BACKUP=~/GarageLedger-Backups/pg-5556-<ts>
```

The same commands are available as `./scripts/gl-boot.sh`, `./scripts/gl-backup-postgres.sh`, and `./scripts/gl-restore-postgres.sh`.

A forgotten `local_account` password does not require restoring a database backup.
Use the [administrative password recovery procedure](AUTH.md#administrative-password-recovery).
It replaces the credential and revokes sessions in one transaction without changing
the account's UUID or garage.

For EVO saves, versioned EVO catalog releases and pointers on the isolated
acceptance stack, see [EVO-RELEASE-RECOVERY.md](EVO-RELEASE-RECOVERY.md).

An exported garage JSON file does not contain login credentials. Restoring an older
database backup that includes `accounts` and `sessions` can restore older credentials
and sessions; use the administrative procedure if the restored account needs a new password.
