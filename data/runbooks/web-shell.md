# Runbook: web shell on a web server

## When it applies

The web server user (www-data, nginx, IIS APPPOOL) or the PHP / Java process starts a shell, discovery commands (id, whoami, uname), downloads (wget, curl) or reads sensitive files (/etc/shadow, /etc/passwd).

## Triage

- A web process starting a shell is the main sign of remote code execution.
- Look up any IP the commands contact.
- Check the web access logs for the request that triggered it.
- WAF blocks with HTTP 403 and no process activity are only attempts.

## Likely false positive

Some applications run documented maintenance commands (image conversion). These are stable and visible in host_history.

## Severity

- Commands executed by the web process: critical (internet facing).
- Blocked attempts only: low (true positive, no case).

## Containment

Take the site offline or isolate the server, find and remove the web shell, rotate secrets present on the server, patch the vulnerability.
