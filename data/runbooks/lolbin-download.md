# Runbook: download with a Windows built-in tool

## When it applies

certutil -urlcache, bitsadmin /transfer, mshta http://..., regsvr32 /i:http, or similar Windows binaries used to fetch or run remote content ("living off the land").

## Triage

- These tools almost never download executables in normal use.
- Look up the source IP or domain.
- Where is the file written? C:\Users\Public, Temp and AppData are common for malware.
- Parent process and user: a mail client or browser parent points to phishing.

## Likely false positive

Rare. Some old installers use bitsadmin. Check host_history before deciding.

## Severity

- Executable downloaded from a malicious or suspicious host: high.
- Followed by execution or network beaconing: critical.

## Containment

Isolate the host, delete and collect the downloaded file, block the IP, check other hosts for the same IP.
