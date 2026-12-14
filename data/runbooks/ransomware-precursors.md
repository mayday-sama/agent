# Runbook: ransomware precursors

## When it applies

Shadow copy deletion (vssadmin delete shadows, wmic shadowcopy delete), backup catalog deletion (wbadmin delete catalog), disabling recovery (bcdedit /set recoveryenabled no), clearing event logs, or mass file renames.

## Triage

- Deletion of shadow copies on a file server is one of the last steps before encryption.
- Who ran it and what is the parent process? A binary in ProgramData, Temp or a user folder is a strong signal.
- Was there a known maintenance? Resizing storage is not deleting it.

## Likely false positive

Documented storage maintenance by the backup service account (vssadmin resize).

## Severity

Critical.

## Containment

Isolate the host now, disable the account, protect backups, look for the same binary on other servers.
