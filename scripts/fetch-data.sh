#!/usr/bin/env bash
# Downloads the public knowledge sources into .data/raw (not committed).
#  - MITRE ATT&CK Enterprise, STIX 2.1 bundle (https://github.com/mitre-attack/attack-stix-data)
#  - Sigma rules (https://github.com/SigmaHQ/sigma), Detection Rule License 1.1
set -euo pipefail

# Pinned versions, so that the knowledge base (and the eval scores) are reproducible.
ATTACK_VERSION="v20.1"
SIGMA_VERSION="r2026-07-01"

RAW=".data/raw"
rm -rf "$RAW/sigma"
mkdir -p "$RAW/sigma"

echo "Downloading MITRE ATT&CK Enterprise $ATTACK_VERSION..."
curl -fsSL -o "$RAW/enterprise-attack.json" \
  https://raw.githubusercontent.com/mitre-attack/attack-stix-data/$ATTACK_VERSION/enterprise-attack/enterprise-attack.json

echo "Downloading Sigma rules $SIGMA_VERSION (process creation and network folders only)..."
curl -fsSL "https://codeload.github.com/SigmaHQ/sigma/tar.gz/refs/tags/$SIGMA_VERSION" \
  | tar -xz -C "$RAW/sigma" --strip-components=1 \
      "sigma-$SIGMA_VERSION/LICENSE" \
      "sigma-$SIGMA_VERSION/rules/windows/process_creation" \
      "sigma-$SIGMA_VERSION/rules/linux/process_creation" \
      "sigma-$SIGMA_VERSION/rules/network"

echo "Done:"
du -sh "$RAW/enterprise-attack.json" "$RAW/sigma"
find "$RAW/sigma/rules" -name '*.yml' | wc -l | xargs echo "Sigma rules:"
