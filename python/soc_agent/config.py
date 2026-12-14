"""Paths, prompts and prices shared with the TypeScript side of the repository."""

import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

DEFAULT_MODEL = os.environ.get("AGENT_MODEL") or "claude-opus-5-5"

# USD per million tokens (Claude API list prices, December 2026). Same table as packages/agent/src/pricing.ts.
PRICES = {
    "claude-opus-5-5": {"input": 4, "output": 20, "cache_write": 5, "cache_read": 0.2},
    "claude-sonnet-5-5": {"input": 2, "output": 10, "cache_write": 2.5, "cache_read": 0.1},
    "claude-haiku-5-5": {"input": 0.1, "output": 0.5, "cache_write": 0.125, "cache_read": 0.01},
}


def load_prompt(version: str) -> str:
    """Prompts live in prompts/<version>.md, read by both agents. A leading HTML comment explains the version."""
    if not re.fullmatch(r"v\d+", version):
        raise ValueError(f"Unknown prompt version {version}")
    text = (ROOT / "prompts" / f"{version}.md").read_text()
    return re.sub(r"^<!--.*?-->\s*", "", text, flags=re.DOTALL).strip()


def latest_prompt() -> str:
    versions = sorted((p.stem for p in (ROOT / "prompts").glob("v*.md")), key=lambda v: int(v[1:]))
    return versions[-1]


def cost_usd(model: str, usage: dict[str, int]) -> float:
    p = PRICES.get(model)
    if p is None:
        return float("nan")
    return (
        usage["input_tokens"] * p["input"]
        + usage["output_tokens"] * p["output"]
        + usage["cache_creation_input_tokens"] * p["cache_write"]
        + usage["cache_read_input_tokens"] * p["cache_read"]
    ) / 1_000_000


def load_env() -> None:
    """Reads the repository .env (KEY=value lines) without overriding variables already set."""
    env = ROOT / ".env"
    if not env.exists():
        return
    for line in env.read_text().splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() and not key.lstrip().startswith("#") and value.strip():
            os.environ.setdefault(key.strip(), value.strip())
