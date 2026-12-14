# Fictional environment

Everything in this folder is made up for the demo: a small company with 14 machines.
IP addresses come from the ranges reserved for documentation (RFC 5737:
192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24), so none of them points to a real host.

- `hosts.json`: asset inventory (owner, role, criticality, what is normal on the machine).
- `ip-reputation.json`: threat intelligence for a few IPs, read by the `lookup_ip` tool.
- `past-alerts.json`: alerts already closed by analysts, read by `host_history` and `similar_alerts`.
  None of them is part of the evaluation set.
