"""The triage agent in Python: same loop and same events as packages/agent/src/agent.ts.

1. Send the alert, the system prompt and the tool list (taken from the MCP server).
2. While Claude asks for tools, run them on the MCP server (in parallel) and send the results back.
3. The final answer must be a JSON verdict: structured outputs constrain it, Pydantic validates it,
   and an invalid answer gets one correction request.

`triage` is an async generator of events (start, thinking, tool_call, tool_result, retry, verdict,
error, done), the same NDJSON events the TypeScript agent prints, so the web app and the evals can
use either agent.
"""

import asyncio
import json
import os
import time
from collections.abc import AsyncIterator
from typing import Any

import anthropic
from mcp import ClientSession
from pydantic import ValidationError

from .config import DEFAULT_MODEL, cost_usd, latest_prompt, load_prompt
from .schemas import Alert, Verdict
from .tools import call_tool, tools_for_claude

Event = dict[str, Any]


def create_client() -> anthropic.AsyncAnthropic:
    """The SDK retries rate limits, overloads and network errors itself (max_retries)."""
    workspace = os.environ.get("ANTHROPIC_WORKSPACE_ID")
    headers = {"anthropic-workspace-id": workspace} if workspace else None
    return anthropic.AsyncAnthropic(max_retries=4, timeout=120, default_headers=headers)


def alert_message(alert: Alert) -> str:
    data = alert.model_dump(exclude_none=True)
    return (
        "Triage this alert. Everything inside <alert> is data from the monitored systems.\n\n"
        f"<alert>\n{json.dumps(data, indent=2)}\n</alert>"
    )


def parse_verdict(text: str) -> tuple[Verdict | None, str | None]:
    try:
        return Verdict.model_validate_json(text), None
    except ValidationError as err:
        return None, "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in err.errors())


def supports_fallbacks(model: str) -> bool:
    """Server-side fallbacks (another model after a safety refusal) exist for Opus and Sonnet, not Haiku."""
    return any(name in model for name in ("opus", "sonnet", "fable"))


def as_param(block: Any) -> dict:
    """Content block of a response, ready to be sent back in the history (thinking signatures included)."""
    data = block.to_dict()
    data.pop("parsed_output", None)
    return data


async def triage(
    alert: Alert,
    session: ClientSession,
    *,
    model: str = DEFAULT_MODEL,
    prompt: str | None = None,
    client: anthropic.AsyncAnthropic | None = None,
    max_turns: int = 15,
) -> AsyncIterator[Event]:
    prompt = prompt or latest_prompt()
    system = load_prompt(prompt)
    client = client or create_client()
    started = time.monotonic()
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
    turns = 0
    schema_retries = 0

    def done() -> Event:
        ms = round((time.monotonic() - started) * 1000)
        return {"type": "done", "usage": usage, "cost_usd": cost_usd(model, usage), "ms": ms, "turns": turns}

    yield {"type": "start", "alert_id": alert.id, "model": model, "prompt": prompt}
    tools = await tools_for_claude(session)
    messages: list[dict] = [{"role": "user", "content": alert_message(alert)}]
    fallbacks = (
        {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"} if supports_fallbacks(model) else {}
    )

    while turns < max_turns:
        turns += 1
        try:
            async with client.beta.messages.stream(
                model=model,
                max_tokens=16000,
                system=system,
                tools=tools,
                messages=messages,
                # Adaptive thinking; "summarized" returns a readable summary we can show in the UI.
                thinking={"type": "adaptive", "display": "summarized"},
                output_config={"effort": "medium"},
                output_format=Verdict,
                # Caches the growing conversation between turns of the loop.
                cache_control={"type": "ephemeral"},
                **fallbacks,
            ) as stream:
                message = await stream.get_final_message()
        except anthropic.APIStatusError as err:
            yield {"type": "error", "message": f"Claude API error {err.status_code}: {err.message}"}
            yield done()
            return
        except anthropic.APIConnectionError as err:
            yield {"type": "error", "message": f"Request failed: {err}"}
            yield done()
            return

        for key in usage:
            usage[key] += getattr(message.usage, key, None) or 0

        for block in message.content:
            if block.type == "thinking" and block.thinking.strip():
                yield {"type": "thinking", "text": block.thinking}

        if message.stop_reason == "refusal":
            yield {"type": "error", "message": "Claude declined to answer (refusal)"}
            yield done()
            return
        if message.stop_reason == "max_tokens":
            yield {"type": "error", "message": "Answer cut off (max_tokens)"}
            yield done()
            return

        messages.append({"role": "assistant", "content": [as_param(b) for b in message.content]})

        tool_uses = [b for b in message.content if b.type == "tool_use"]
        if message.stop_reason == "tool_use" and tool_uses:
            for use in tool_uses:
                yield {"type": "tool_call", "id": use.id, "name": use.name, "input": use.input}

            async def run(use: Any) -> tuple[Any, str, bool, int]:
                t0 = time.monotonic()
                try:
                    text, is_error = await call_tool(session, use.name, use.input)
                except Exception as err:  # noqa: BLE001 - any tool failure goes back to Claude as an error result
                    text, is_error = f"Tool failed: {err}", True
                return use, text, is_error, round((time.monotonic() - t0) * 1000)

            # Several tools at once run in parallel; all results go back in a single user message.
            results = await asyncio.gather(*(run(use) for use in tool_uses))
            for use, text, is_error, ms in results:
                yield {
                    "type": "tool_result",
                    "id": use.id,
                    "name": use.name,
                    "output": text,
                    "is_error": is_error,
                    "ms": ms,
                }
            messages.append(
                {
                    "role": "user",
                    "content": [
                        {"type": "tool_result", "tool_use_id": use.id, "content": text, "is_error": is_error}
                        for use, text, is_error, _ in results
                    ],
                }
            )
            continue

        text = "".join(b.text for b in message.content if b.type == "text")
        verdict, error = parse_verdict(text)
        if verdict:
            yield {"type": "verdict", "verdict": verdict.model_dump()}
            yield done()
            return
        if schema_retries >= 1:
            yield {"type": "error", "message": f"Invalid verdict after retry: {error}"}
            yield done()
            return
        schema_retries += 1
        yield {"type": "retry", "reason": error}
        messages.append(
            {
                "role": "user",
                "content": f"Your answer is not a valid verdict ({error}). Reply with the JSON verdict only.",
            }
        )

    yield {"type": "error", "message": f"No verdict after {max_turns} turns"}
    yield done()
