# Runbook: encoded or hidden PowerShell

## When it applies

PowerShell started with -enc / -EncodedCommand, -w hidden, -nop, or a download cradle (IEX, DownloadString, Invoke-WebRequest piped to IEX).

## Triage

- Decode the base64 (UTF-16LE) and read the script.
- Look at the parent process: Office (WINWORD.EXE, EXCEL.EXE, OUTLOOK.EXE) or mshta starting PowerShell is almost always malicious.
- Look up any IP or domain in the script.
- Check host_history: management tools (SCCM CcmExec.exe, RMM agents) run encoded scripts every day.

## Likely false positive

Endpoint management servers and IT admin consoles running inventory or Active Directory scripts, with a parent process that belongs to the tool.

## Severity

- Download and execution from a malicious IP, or Office parent: critical.
- Unknown script on a user workstation: high.
- Known admin or management script: low (false positive).

## Containment

Isolate the host, collect the decoded script, block the IP, look for persistence (Run keys, scheduled tasks), reset the user's credentials.
