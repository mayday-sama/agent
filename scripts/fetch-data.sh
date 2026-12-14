#!/usr/bin/env bash
# Downloads the public knowledge sources into .data/raw (not committed).
#  - MITRE ATT&CK Enterprise, STIX 2.1 bundle (https://github.com/mitre-attack/attack-stix-data)
#  - Sigma rules (https://github.com/SigmaHQ/sigma), Detection Rule License 1.1
set -euo pipefail

RAW=".data/raw"
mkdir -p "$RAW/sigma"

echo "Downloading MITRE ATT&CK Enterprise..."
curl -fsSL -o "$RAW/enterprise-attack.json" \
  https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json

echo "Downloading Sigma rules (process creation and network folders only)..."
curl -fsSL https://codeload.github.com/SigmaHQ/sigma/tar.gz/refs/heads/master \
  | tar -xz -C "$RAW/sigma" --strip-components=1 \
      sigma-master/LICENSE \
      sigma-master/rules/windows/process_creation \
      sigma-master/rules/linux/process_creation \
      sigma-master/rules/network

echo "Done:"
du -sh "$RAW/enterprise-attack.json" "$RAW/sigma"
find "$RAW/sigma/rules" -name '*.yml' | wc -l | xargs echo "Sigma rules:"
