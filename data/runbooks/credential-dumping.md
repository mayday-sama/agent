# Runbook: credential dumping

## When it applies

Access to LSASS memory (procdump, rundll32 comsvcs.dll MiniDump, mimikatz), copies of the SAM or SYSTEM hives (reg save), or of the Active Directory database (ntdsutil ifm, vssadmin + ntds.dit).

## Triage

- These actions give the attacker passwords or hashes. They are not part of normal administration.
- On a domain controller, assume every domain account may be exposed.
- Identify the account that ran the command and where it logged in from.

## Likely false positive

Very rare. A documented forensic collection with a ticket. A scheduled wbadmin system state backup by the backup account is a backup, not a dump.

## Severity

Critical, especially on a domain controller.

## Containment

Isolate the host, reset the account that ran the command, plan a reset of privileged accounts (and krbtgt twice for a DC), hunt for lateral movement.
