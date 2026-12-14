"""FastAPI service for the Python agent.

    uv run uvicorn soc_agent.api:app --port 8000

POST /triage {"alert": {...}, "model": "...", "prompt": "v2"} streams the agent events as NDJSON,
one JSON object per line, the same format as the Next.js route /api/triage.
"""

import json
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .agent import triage
from .config import DEFAULT_MODEL, latest_prompt, load_env
from .schemas import Alert
from .tools import connect_tool_server

Model = Literal["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]


class TriageRequest(BaseModel):
    alert: Alert
    model: Model = DEFAULT_MODEL  # type: ignore[assignment]
    prompt: str | None = None


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # One MCP server for the whole service: requests share it (MCP calls carry their own ids).
    load_env()
    async with AsyncExitStack() as stack:
        app.state.tools = await stack.enter_async_context(connect_tool_server())
        yield


app = FastAPI(title="SOC triage agent (Python)", lifespan=lifespan)


@app.get("/health")
async def health() -> dict:
    tools = await app.state.tools.list_tools()
    return {"status": "ok", "tools": [t.name for t in tools.tools], "latest_prompt": latest_prompt()}


@app.post("/triage")
async def run_triage(body: TriageRequest, request: Request) -> StreamingResponse:
    async def events() -> AsyncIterator[str]:
        async for event in triage(body.alert, request.app.state.tools, model=body.model, prompt=body.prompt):
            if await request.is_disconnected():
                break
            yield json.dumps(event) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")
