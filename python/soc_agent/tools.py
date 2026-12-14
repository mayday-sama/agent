"""Connection to the MCP server of the repository (TypeScript), from Python.

The server is started as a child process over stdio, exactly like the
TypeScript agent and Claude Desktop do. MCP is the contract between the two
languages: this file knows nothing about how the tools are implemented.
"""

import shutil
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from mcp import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client

from .config import ROOT


@asynccontextmanager
async def connect_tool_server() -> AsyncIterator[ClientSession]:
    node = shutil.which("node")
    if node is None:
        raise RuntimeError("Node.js is needed to run the MCP server (packages/mcp-server)")
    params = StdioServerParameters(
        command=node,
        args=[str(ROOT / "node_modules/tsx/dist/cli.mjs"), str(ROOT / "packages/mcp-server/src/index.ts")],
        cwd=str(ROOT),
    )
    async with stdio_client(params) as (read, write), ClientSession(read, write) as session:
        await session.initialize()
        yield session


async def tools_for_claude(session: ClientSession) -> list[dict]:
    """MCP tool definitions use JSON Schema, like the Claude API: only the field names change."""
    result = await session.list_tools()
    return [{"name": t.name, "description": t.description or "", "input_schema": t.input_schema} for t in result.tools]


async def call_tool(session: ClientSession, name: str, arguments: dict) -> tuple[str, bool]:
    result = await session.call_tool(name, arguments)
    text = "\n".join(c.text for c in result.content if c.type == "text")
    return text, bool(result.is_error)
