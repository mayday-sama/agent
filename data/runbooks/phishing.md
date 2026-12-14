# Runbook: phishing email

## When it applies

An email gateway alert on a suspicious email, or a report that a user clicked a link or opened an attachment.

## Triage

- Check the sender domain: lookalike of a known brand or internal domain is a strong signal.
- Look up the link or attachment host with lookup_ip.
- Check the user's history: repeated targets are common.
- Did the user click, enter credentials, or open a macro document? A delivered email that nobody opened is less urgent than a click.

## Likely false positive

Newsletters from known vendors, invoices from known suppliers with clean attachments, internal tools sending automated mail.

## Severity

- Click on a credential harvesting page or macro document opened: high.
- Delivered but not opened: medium, except when the target is an executive or the payload is confirmed malicious (sandbox shows execution): high, and open a case to pull the email from the mailbox before it is opened.
- Blocked or benign: low.

## Containment

Reset the user's password and revoke sessions, block the sender domain and the URL, search for the same email in other mailboxes, open a case for any click.
