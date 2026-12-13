# Local account recovery

A forgotten `local_account` password does not require restoring a database backup.
Use the [administrative password recovery procedure](AUTH.md#administrative-password-recovery).
It replaces the credential and revokes sessions in one transaction without changing
the account's UUID or garage.

For EVO saves, versioned EVO catalog releases and pointers on the isolated
acceptance stack, see [EVO-RELEASE-RECOVERY.md](EVO-RELEASE-RECOVERY.md).

An exported garage JSON file does not contain login credentials. Restoring an older
database backup that includes `accounts` and `sessions` can restore older credentials
and sessions; use the administrative procedure if the restored account needs a new password.
