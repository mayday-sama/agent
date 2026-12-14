# Runbook: persistence on Windows

## When it applies

New Run or RunOnce registry keys, scheduled tasks, services or startup folder entries.

## Triage

- What binary does it point to? AppData, Temp, Public and ProgramData paths with random or brand-like names (OneDrive Update, Updater) are suspicious.
- Who created it and from which parent process? A hidden PowerShell parent is a strong signal.
- Management tools (SCCM) create tasks pointing to their own folders, as SYSTEM.

## Likely false positive

Software installers and endpoint management, with signed binaries in Program Files or the tool's own folder.

## Severity

Unknown binary in a user writable folder: high.

## Containment

Collect and remove the binary and the persistence entry, isolate the host, look for the initial access.
