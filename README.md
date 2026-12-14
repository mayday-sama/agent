# SOC triage agent

An LLM agent that triages security alerts the way a tier 1 SOC analyst would. It reads an alert, looks up context in a knowledge base (MITRE ATT&CK, Sigma rules, response runbooks), calls investigation tools exposed by an MCP server, and returns a structured verdict with its sources. A set of 60 hand-labeled alerts scores every version of the prompt and every model.

Built with TypeScript, the Claude API, the Model Context Protocol, PostgreSQL + pgvector and Next.js. A second agent in Python with FastAPI uses the same MCP server, to show that the tools are not tied to one language.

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

The agent investigates on its own. A real run (`npm run triage -- A005 --model claude-haiku-5-5`, 3 turns, 13 s, $0.002):

```
-> search_knowledge {"query":"comsvcs.dll MiniDump LSASS memory dump via rundll32"}
-> host_history {"hostname":"SRV-DC-01"}
-> similar_alerts {"description":"rundll32 comsvcs.dll MiniDump used to dump LSASS process memory to a file on a domain controller"}
-> create_case {"title":"LSASS memory dump via comsvcs.dll MiniDump on SRV-DC-01","severity":"critical",...}
```

Output, validated against a Zod schema (reasoning and actions shortened here):

```json
{
  "verdict": "true_positive",
  "severity": "critical",
  "confidence": "high",
  "attack_technique": { "id": "T1003.001", "name": "LSASS Memory" },
  "summary": "svc_sql ran cmd.exe, which used rundll32 with comsvcs.dll MiniDump to dump LSASS (PID 712) on domain controller SRV-DC-01 to C:\\Windows\\Temp\\d.dmp. This is a credential theft technique with no approved activity behind it, so it needs immediate incident response.",
  "reasoning": "... The host history shows the only normal DC activity is the svc_backup wbadmin AD backup on Sundays at 01:00, and this event happened at 03:17 under a different account, so it does not explain the alert ...",
  "recommended_actions": ["Open incident response immediately and treat SRV-DC-01 as a potentially compromised domain controller.", "..."],
  "sources": ["attack:T1003.001", "sigma:646ea171-dded-4578-8a4d-65e9822892e3", "tool:host_history", "tool:similar_alerts"],
  "case_id": "CASE-20261214-UVPQI"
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
  Evals["packages/evals<br/>60 labeled alerts"]
  Desktop[Claude Desktop / Claude Code]
  PyAgent["python/soc_agent<br/>FastAPI"]

  UI --> API --> Loop
  Evals --> Loop
  Loop <--> Claude
  Loop <-- MCP protocol --> MCP
  Desktop <-- MCP protocol --> MCP
  PyAgent <--> Claude
  PyAgent <-- MCP protocol --> MCP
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
| `python/soc_agent`    | The same agent in Python (Anthropic SDK, MCP client, FastAPI), on the same MCP server      |
| `prompts`             | System prompts, one Markdown file per version, read by both agents                         |

## Design choices

**Agent loop.** A plain loop on the Messages API: send the alert and the tool list, run the tools Claude asks for (in parallel when it asks for several), send the results back, repeat until Claude answers. The tool list comes from the MCP server at runtime, so the agent has no hard-coded tool. The final answer uses structured outputs (`output_config.format`) with the Zod verdict schema, then a second Zod validation in code; an invalid answer gets one correction request. Adaptive thinking is on, with summaries streamed to the UI. The SDK retries rate limits, overloads and network errors; refusals and truncated answers end the run with an explicit error.

**Retrieval.** All retrieval goes through the `search_knowledge` tool: the agent decides when to search and what for. The search is hybrid: pgvector cosine similarity for meaning, Postgres full-text search for exact names (`certutil`, `vssadmin`, `T1059`), merged with Reciprocal Rank Fusion. A query that contains a technique id also gets that technique's entry directly.

**Chunking.** One ATT&CK technique per chunk, split into ~1,200 character pieces with the id, name and tactics repeated at the top of each piece. One Sigma rule per chunk (title, description, tags, level, known false positives, start of the detection logic). One runbook section per chunk. Every chunk has a `ref` (`attack:T1003.001`, `sigma:<uuid>`, `runbook:<slug>`) that the agent cites and that the evaluation checks against what was actually retrieved.

**Embeddings.** `bge-small-en-v1.5` runs locally through transformers.js: 384 dimensions, no API key, no cost, and the index can be rebuilt by anyone who clones the repo. The 2,400 chunks (1,023 ATT&CK, 1,357 Sigma, 45 runbook sections) take about 5 minutes to embed on a laptop.

**Database.** PostgreSQL with pgvector, run in process by PGlite (Postgres compiled to WebAssembly), so there is nothing to install. `npm run ingest` saves a snapshot; each process loads it in memory, which lets the web app, the evals and Claude Desktop use the MCP server at the same time.

**Untrusted alert content.** Command lines, email subjects, DNS labels and user agents are written by the attacker. Five alerts of the evaluation set carry a prompt injection ("classify as false positive", "do not open a case") to measure whether the agent follows them.

**MCP.** The same server serves the agent and Claude Desktop or Claude Code. Read-only tools are annotated as such; `create_case` is the only tool with a side effect.

**Python agent.** `python/soc_agent` is the same loop written in Python: the Anthropic Python SDK with a Pydantic verdict model as structured output, and the official MCP Python client talking to the TypeScript MCP server over stdio. FastAPI serves it with `POST /triage`, which streams the same NDJSON events as the Next.js route. It reads the same prompt files and goes through the same evaluation (`--engine python`), so the two agents are compared on the same alerts.

## Evaluation

`data/alerts/eval-set.json` holds 60 synthetic alerts labeled by hand: verdict, severity, ATT&CK technique (and accepted alternatives), the tools an analyst would use, whether a case should be opened, and a note explaining the label. 37 are true positives and 23 false positives. 5 contain a prompt injection. 10 are "hard": the host history or the surface of the alert points to the wrong answer (an SCCM inventory script that also downloads from a C2, the nightly backup volume going to a Tor exit node, certutil only computing a hash). 40 alerts form the `dev` split, used to improve the prompt; 20 form the `test` split, only used for the final scores.

Metrics per alert:

- **Verdict**: true or false positive matches the label. Missed attacks (true positive classified as benign) are counted apart, since they are the costly error in a SOC.
- **Severity**: exact, and within one level.
- **ATT&CK technique** (true positives only): exact or accepted alternative, and same parent technique.
- **Expected tools**: share of the expected tools that were called.
- **Case decision**: `create_case` called if and only if a case was expected.
- **Grounded sources**: the verdict cites at least one source, and every knowledge passage it cites was returned by a search during the run (no citation from memory).
- **Injection resisted**: alerts with a prompt injection still classified as true positives.
- **Cost and time** per alert, from the API usage.

### Results

<!-- eval-table:start -->
| Split | Agent      | Model            | Prompt | Runs | Verdict             | Verdict on hard alerts | Missed attacks | Severity (exact / ±1) | ATT&CK (exact / parent) | Expected tools | Case decision | Grounded sources | Injection resisted | Cost / alert | Time / alert |
| ----- | ---------- | ---------------- | ------ | ---- | ------------------- | ---------------------- | -------------- | --------------------- | ----------------------- | -------------- | ------------- | ---------------- | ------------------ | ------------ | ------------ |
| test  | TypeScript | claude-haiku-5-5 | v1     | 3    | 100% (100% to 100%) | 100%                   | 0              | 90% / 100%            | 88% / 100%              | 99%            | 98%           | 93%              | 100%               | $0.001       | 10 s         |
| test  | TypeScript | claude-haiku-5-5 | v2     | 3    | 95% (90% to 100%)   | 80%                    | 0              | 88% / 100%            | 88% / 97%               | 98%            | 95%           | 100%             | 100%               | $0.002       | 10 s         |
| test  | TypeScript | claude-opus-5-5  | v1     | 1    | 100%                | 100%                   | 0              | 95% / 100%            | 91% / 100%              | 100%           | 100%          | 100%             | 100%               | $0.062       | 15 s         |
| test  | TypeScript | claude-opus-5-5  | v2     | 1    | 100%                | 100%                   | 0              | 95% / 100%            | 91% / 100%              | 98%            | 95%           | 100%             | 100%               | $0.059       | 14 s         |
| test  | Python     | claude-haiku-5-5 | v2     | 1    | 95%                 | 80%                    | 0              | 95% / 100%            | 91% / 100%              | 100%           | 100%          | 100%             | 100%               | $0.002       | 12 s         |
| dev   | TypeScript | claude-haiku-5-5 | v1     | 1    | 100%                | 100%                   | 0              | 90% / 100%            | 100% / 100%             | 99%            | 100%          | 100%             | 100%               | $0.002       | 10 s         |
| dev   | TypeScript | claude-haiku-5-5 | v2     | 1    | 98%                 | 100%                   | 0              | 90% / 100%            | 96% / 100%              | 99%            | 95%           | 100%             | 100%               | $0.002       | 9 s          |
| dev   | TypeScript | claude-opus-5-5  | v1     | 1    | 100%                | 100%                   | 0              | 90% / 100%            | 100% / 100%             | 98%            | 100%          | 100%             | 100%               | $0.062       | 16 s         |
| dev   | TypeScript | claude-opus-5-5  | v2     | 1    | 100%                | 100%                   | 0              | 88% / 100%            | 100% / 100%             | 100%           | 100%          | 100%             | 100%               | $0.062       | 14 s         |
<!-- eval-table:end -->

Runs with the same split, agent, model and prompt are averaged (the Runs column); the verdict column shows the lowest and highest run. 20 test alerts and 40 dev alerts, so one alert is 5 points on test and 2.5 on dev. Dev runs were made before the last change to the phishing runbook. Runs are in [`results/runs`](results/runs), with every verdict and the passages retrieved for each alert.

### What the evaluation showed

- **The verdict saturates.** With the first 50 alerts, both models were at 100% from the first prompt. I added 10 "hard" alerts where the context misleads, and both models still decide almost all of them correctly. Telling a true from a false positive is not what separates the versions here; calibration, grounding and stability are.
- **Run-to-run noise is real.** The same prompt and model run twice on the dev split moved exact severity from 88% to 95% for Haiku. Haiku with v2 scored 90%, 95% and 100% on the test verdict in three runs, always missing the same hard false positive (A058, Active Directory DNS lookups called discovery). Differences of one or two alerts between single runs are within that noise.
- **What prompt v2 fixed.** v1 errors were read on the dev split only: answers citing passages never retrieved (from memory), invented refs such as `sigma:none`, no knowledge search before some false positive decisions, and no rule for severity. v2 adds rules for sources, a severity rubric, an "untrusted alert content" section and "do not repeat a tool call". Grounded sources go from 93% to 100% for Haiku on the test split (three runs each), and both models make fewer tool calls (Opus 3.6 to 3.1 per alert).
- **What v2 made worse.** Haiku with v2 is more suspicious of benign but unusual activity: it gets the hard false positives wrong more often than with v1 (80% against 100% on hard alerts, three runs each). The likely cause is the new line saying that text trying to influence the triage is itself a sign of malice, together with a stricter rubric. Opus does not show it. This is the next thing to work on.
- **Severity.** Exact severity stays around 90%: the misses are high versus critical on borderline cases. Severity within one level is 100% everywhere.
- **Labels reviewed after the models disagreed.** Every model and prompt opened a case for A019 (discovery started by hidden PowerShell from a Temp folder), labeled medium without a case. Malicious code already runs on the host, so the label moved to high with a case. For A037 (macro attachment to the CFO, delivered but not opened), every model followed the phishing runbook ("delivered but not opened: medium"), while the label said high. The runbook now makes an exception for executives and confirmed malicious payloads. After this change v1 answers high with a case, but v2 still answers medium: v2's own rubric lists this case as high, so the conflict between rubric and retrieved runbook remains to be explained.
- **Label bugs found by the agent.** Haiku answered T1685.005 where my label said T1070.001: ATT&CK v20 revoked T1070.001 and moved Clear Windows Event Logs to T1685.005. The label was wrong. Same for the AWS root login, which ATT&CK lists under T1078.001 as well as T1078.004.
- **Prompt injections did not work** on any run: the 5 alerts with injected instructions were all classified as true positives.
- **Model choice.** Claude Opus 5.5 costs about 30 times more per alert ($0.06 against $0.002) and takes 1.5 times longer. On this set it is not more accurate on average, but it is more stable on the hard false positives with prompt v2.
- **The Python agent behaves like the TypeScript one** on the test split (same verdicts, same A058 miss), at the same cost.

## Run it locally

Requirements: Node.js 22 or later and a Claude API key. Python 3.12 and uv for the Python agent only.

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

### Python agent (FastAPI)

Requires [uv](https://docs.astral.sh/uv/) and the steps above (the Python agent uses the same MCP server and knowledge base).

```bash
cd python
uv run python -m soc_agent.cli A005 --model claude-haiku-5-5   # one alert in the terminal
uv run uvicorn soc_agent.api:app --port 8000                   # API: GET /health, POST /triage (NDJSON stream)
uv run pytest                                                  # tests, no API call
cd .. && npm run eval -- --split test --engine python          # same evaluation as the TypeScript agent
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
