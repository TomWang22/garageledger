# Personal cutover runbook

## Password lifecycle (product capabilities)

- **Known password:** use Settings → Security. The authenticated change requires the
  current password and signs out all sessions.
- **Forgotten password:** administrative recovery is supported for `local_account`.
  The operator uses `scripts/gl-admin-reset-password.sh` and confirms the new password
  at hidden terminal prompts. See the [operator procedure](../../AUTH.md#administrative-password-recovery)
  for database selection and safeguards. No email delivery or HTTP reset endpoint exists.
- **After either action:** sign in again. Account UUID, `account:<uuid>` ownership,
  garage contents and other accounts are preserved.

Workstream B acceptance uses disposable accounts on **5556** only. The `tw5126`
credential freeze remains in effect; support for the CLI does not authorize a live
reset, migration 005, or garage claim.
