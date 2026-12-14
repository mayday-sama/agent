"""Triage one alert from the terminal with the Python agent.

uv run python -m soc_agent.cli A005
uv run python -m soc_agent.cli --stdin --json < alert.json   (one JSON event per line, used by the evals)
options: --model claude-haiku-5-5 --prompt v2
"""

import argparse
import asyncio
import json
import sys

from .agent import triage
from .config import DEFAULT_MODEL, ROOT, latest_prompt, load_env
from .schemas import Alert
from .tools import connect_tool_server


def find_alert(alert_id: str) -> Alert | None:
    items = json.loads((ROOT / "data/alerts/eval-set.json").read_text())
    for item in items:
        if item["alert"]["id"] == alert_id:
            return Alert.model_validate(item["alert"])
    return None


def one_line(text: str, n: int) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= n else flat[:n] + "..."


def show(event: dict) -> None:
    match event["type"]:
        case "start":
            print(f"Triage {event['alert_id']} with {event['model']} (prompt {event['prompt']}), Python agent\n")
        case "thinking":
            print(f"  [thinking] {one_line(event['text'], 300)}")
        case "tool_call":
            print(f"  -> {event['name']} {json.dumps(event['input'])}")
        case "tool_result":
            flag = " ERROR" if event["is_error"] else ""
            print(f"  <- {event['name']} ({event['ms']} ms){flag} {one_line(event['output'], 160)}")
        case "retry":
            print(f"  [retry] {event['reason']}")
        case "verdict":
            print("\n" + json.dumps(event["verdict"], indent=2))
        case "error":
            print(f"\nERROR: {event['message']}")
        case "done":
            print(f"\n{event['turns']} turns, {event['ms'] / 1000:.1f} s, ${event['cost_usd']:.4f}")


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("alert_id", nargs="?")
    parser.add_argument("--stdin", action="store_true", help="read the alert JSON on standard input")
    parser.add_argument("--json", action="store_true", help="print one JSON event per line")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--prompt", default=latest_prompt())
    args = parser.parse_args()

    load_env()
    alert = Alert.model_validate_json(sys.stdin.read()) if args.stdin else find_alert(args.alert_id or "")
    if alert is None:
        parser.print_usage(sys.stderr)
        return 1

    async with connect_tool_server() as session:
        async for event in triage(alert, session, model=args.model, prompt=args.prompt):
            if args.json:
                print(json.dumps(event), flush=True)
            else:
                show(event)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
