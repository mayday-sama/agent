// Prints the snippet to add the MCP server to Claude Desktop or Claude Code: npm run mcp:config
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const server = {
  command: process.execPath,
  args: [resolve(root, "node_modules/tsx/dist/cli.mjs"), resolve(root, "packages/mcp-server/src/index.ts")],
};

console.log("Claude Desktop: add this to claude_desktop_config.json (Settings > Developer > Edit Config):\n");
console.log(JSON.stringify({ mcpServers: { "soc-triage": server } }, null, 2));
console.log("\nClaude Code:\n");
console.log(`claude mcp add soc-triage -- ${server.command} ${server.args.join(" ")}`);
