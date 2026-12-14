# Runbook: brute force and password spraying

## When it applies

Many failed logins on one account (brute force), or one failure on many accounts (password spraying), followed or not by a success.

## Triage

- Was there a successful login after the failures? This is the key question.
- Source IP reputation: Tor exit nodes, scanners and unknown foreign IPs versus the corporate VPN.
- Time of day and the user's usual locations.
- Spraying from an internal host means that host is probably compromised.

## Likely false positive

A user mistyping a password a few times from the corporate VPN, a service with an expired password.

## Severity

- Success after failures from a suspicious IP: high.
- Spraying from an internal host: high.
- Internet scanning on an exposed service with no success: low (true positive, no case).

## Containment

Disable or reset the account, revoke sessions, enforce MFA, block the source IP. For an internal source, investigate the host.
