# Runbook: DNS tunneling and exfiltration

## When it applies

High volume of DNS queries to one domain with long, random or base64-looking subdomains, or many TXT queries.

## Triage

- Look at the subdomain labels: long encoded labels that change on every query point to data being sent out.
- How many distinct subdomains and how many bytes in total?
- Is the parent domain known (CDN, package registry, Microsoft) or new?
- Which process sends the queries, on which host?

## Likely false positive

Developer machines resolving package registries, antivirus cloud lookups, CDNs. These use short, readable labels on well known domains.

## Severity

- Encoded labels to an unknown domain from a server holding sensitive data: critical.
- Encoded labels from a workstation: high.

## Containment

Block the domain on the DNS resolver, isolate the host, identify the process and what data was read.
