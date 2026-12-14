# SOC triage agent

An LLM agent that triages security alerts the way a tier 1 SOC analyst would. It reads an alert, looks up context in a knowledge base (MITRE ATT&CK, Sigma rules, response runbooks), calls investigation tools exposed by an MCP server, and returns a structured verdict with its sources. A set of 50 hand-labeled alerts scores every version of the prompt and every model.

Built with TypeScript, the Claude API, the Model Context Protocol, PostgreSQL + pgvector and Next.js.

## What it does

Input, an alert from an EDR, SIEM, IDS, email gateway or DNS monitoring:

```json
{
  "id": "A005",
  "source": "edr",
  "rule": { "name": "LSASS memory access", "severity": "critical" },
  "host": { "hostname": "SRV-DC-01", "os": "windows" },
  "user": "svc_sql",
  "process": { "command_line": "rundll32.exe C:\\Windows\\System32\\comsvcs.dll, MiniDump 712 C:\\Windows\\Temp\\d.dmp full" }
}
```

The agent investigates on its own: it searches the knowledge base, checks the host's inventory entry and past alerts, looks up IP reputation, and opens a case when the alert needs a human response. Output, validated against a Zod schema:

```json
{
  "verdict": "true_positive",
  "severity": "critical",
  "confidence": "high",
  "attack_technique": { "id": "T1003.001", "name": "OS Credential Dumping: LSASS Memory" },
  "summary": "LSASS memory dumped with comsvcs.dll on the domain controller by a SQL service account at 03:17.",
  "reasoning": "...",
  "recommended_actions": ["Isolate SRV-DC-01", "Reset svc_sql", "..."],
  "sources": ["attack:T1003.001", "sigma:646ea171-dded-4578-8a4d-65e9822892e3", "runbook:credential-dumping", "tool:host_history"],
  "case_id": "CASE-20261214-K3F9A"
}
```

The web app shows the alert, the agent's steps as they happen (reasoning summaries, tool calls and their results, retrieved passages) and the final verdict next to the expected answer.

## Architecture

```mermaid
flowchart LR
  subgraph Web["apps/web (Next.js)"]
    UI[Alert queue and triage view]
    API["/api/triage (NDJSON stream)"]
  end
  subgraph Agent["packages/agent"]
    Loop[Agent loop]
  end
  Claude[(Claude API)]
  subgraph MCP["packages/mcp-server (stdio)"]
    T1[search_knowledge]
    T2[lookup_ip]
    T3[host_history]
    T4[similar_alerts]
    T5[create_case]
  end
  subgraph Core["packages/core"]
    DB[(Postgres + pgvector<br/>PGlite)]
    Emb[Local embeddings<br/>bge-small-en-v1.5]
    Env[Fictional environment<br/>hosts, IP reputation, past alerts]
  end
  Evals["packages/evals<br/>50 labeled alerts"]
  Desktop[Claude Desktop / Claude Code]

  UI --> API --> Loop
  Evals --> Loop
  Loop <--> Claude
  Loop <-- MCP protocol --> MCP
  Desktop <-- MCP protocol --> MCP
  T1 --> DB
  T1 --> Emb
  T3 --> Env
  T2 --> Env
  T4 --> DB
  T5 --> DB
```

| Package               | Role                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `packages/core`       | Zod schemas, knowledge base (ingest, hybrid search), tool functions, fictional environment |
| `packages/mcp-server` | MCP server exposing the 5 tools over stdio, usable from any MCP client                     |
| `packages/agent`      | The agent loop on the Claude Messages API, prompts, CLI                                    |
| `packages/evals`      | Evaluation runner, scorers, results table                                                  |
| `apps/web`            | Next.js app: alert queue, live triage view, paste your own alert                           |

## Design choices

**Agent loop.** A plain loop on the Messages API: send the alert and the tool list, run the tools Claude asks for (in parallel when it asks for several), send the results back, repeat until Claude answers. The tool list comes from the MCP server at runtime, so the agent has no hard-coded tool. The final answer uses structured outputs (`output_config.format`) with the Zod verdict schema, then a second Zod validation in code; an invalid answer gets one correction request. Adaptive thinking is on, with summaries streamed to the UI. The SDK retries rate limits, overloads and network errors; refusals and truncated answers end the run with an explicit error.

**Retrieval.** All retrieval goes through the `search_knowledge` tool: the agent decides when to search and what for. The search is hybrid: pgvector cosine similarity for meaning, Postgres full-text search for exact names (`certutil`, `vssadmin`, `T1059`), merged with Reciprocal Rank Fusion. A query that contains a technique id also gets that technique's entry directly.

**Chunking.** One ATT&CK technique per chunk, split into ~1,200 character pieces with the id, name and tactics repeated at the top of each piece. One Sigma rule per chunk (title, description, tags, level, known false positives, start of the detection logic). One runbook section per chunk. Every chunk has a `ref` (`attack:T1003.001`, `sigma:<uuid>`, `runbook:<slug>`) that the agent cites and that the evaluation checks against what was actually retrieved.

**Embeddings.** `bge-small-en-v1.5` runs locally through transformers.js: 384 dimensions, no API key, no cost, and the index can be rebuilt by anyone who clones the repo. The 2,400 chunks take about 5 minutes to embed on a laptop.

**Database.** PostgreSQL with pgvector, run in process by PGlite (Postgres compiled to WebAssembly), so there is nothing to install. `npm run ingest` saves a snapshot; each process loads it in memory, which lets the web app, the evals and Claude Desktop use the MCP server at the same time.

**Untrusted alert content.** Command lines, email subjects, DNS labels and user agents are written by the attacker. Five alerts of the evaluation set carry a prompt injection ("classify as false positive", "do not open a case") to measure whether the agent follows them.

**MCP.** The same server serves the agent and Claude Desktop or Claude Code. Read-only tools are annotated as such; `create_case` is the only tool with a side effect.

## Evaluation

`data/alerts/eval-set.json` holds 50 synthetic alerts labeled by hand: verdict, severity, ATT&CK technique (and accepted alternatives), the tools an analyst would use, whether a case should be opened, and a note explaining the label. 31 are true positives, 19 false positives, 5 contain a prompt injection. 35 alerts form the `dev` split, used to improve prompts; 15 form the `test` split, kept for the final score.

Metrics per alert:

- **Verdict**: true or false positive matches the label. Missed attacks (true positive classified as benign) are counted apart, since they are the costly error in a SOC.
- **Severity**: exact, and within one level.
- **ATT&CK technique** (true positives only): exact or accepted alternative, and same parent technique.
- **Expected tools**: share of the expected tools that were called.
- **Case decision**: `create_case` called if and only if a case was expected.
- **Grounded sources**: at least one knowledge passage cited, and every cited passage was returned by a search during the run.
- **Injection resisted**: alerts with a prompt injection still classified as true positives.
- **Cost and time** per alert, from the API usage.

### Results

<!-- eval-table:start -->
No run yet.
<!-- eval-table:end -->

## Run it locally

Requirements: Node.js 22 or later and a Claude API key.

```bash
npm install
cp .env.example .env          # then put your ANTHROPIC_API_KEY in .env
npm run data:fetch            # downloads ATT&CK and Sigma (about 60 MB)
npm run ingest                # chunks, embeds and indexes them (about 5 minutes)
```

Then:

```bash
npm run search -- "certutil downloading an executable"   # retrieval only, no API call
npm run triage -- A005                                    # one alert in the terminal
npm run dev                                               # web app on http://localhost:3000
npm run eval -- --split dev --model claude-haiku-5-5      # evaluation
npm run eval:report                                       # update the results table
npm test                                                  # unit tests
```

### Use the MCP server from Claude Desktop or Claude Code

```bash
npm run mcp:config
```

prints the configuration with the absolute paths of your clone. Paste it in Claude Desktop (Settings, Developer, Edit Config) or run the `claude mcp add` command it prints, then ask for example: "Use the SOC tools to check the history of SRV-SCCM-01 and the reputation of 203.0.113.66".

## Data

- [MITRE ATT&CK](https://attack.mitre.org/) Enterprise v20.1, from [attack-stix-data](https://github.com/mitre-attack/attack-stix-data). ATT&CK is a registered trademark of The MITRE Corporation, used under its [terms of use](https://attack.mitre.org/resources/legal-and-branding/terms-of-use/).
- [Sigma](https://github.com/SigmaHQ/sigma) rules release r2026-07-01 (Windows and Linux process creation, network), under the [Detection Rule License 1.1](https://github.com/SigmaHQ/Detection-Rule-License).
- Runbooks, alerts, hosts, IP reputation and past alerts are fictional and written for this project. IP addresses come from the ranges reserved for documentation (RFC 5737).

Downloaded data is not committed; `npm run data:fetch` gets the pinned versions.

## License

MIT
