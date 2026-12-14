"""Tests that need neither the Claude API nor the MCP server."""

import json

from fastapi.testclient import TestClient

from soc_agent.agent import alert_message, parse_verdict, supports_fallbacks
from soc_agent.api import app
from soc_agent.config import ROOT, cost_usd, latest_prompt, load_prompt
from soc_agent.schemas import Alert, Verdict

VERDICT = {
    "verdict": "true_positive",
    "severity": "critical",
    "confidence": "high",
    "attack_technique": {"id": "T1003.001", "name": "LSASS Memory"},
    "summary": "s",
    "reasoning": "r",
    "recommended_actions": ["isolate"],
    "sources": ["attack:T1003.001"],
    "case_id": None,
}


def test_parse_valid_verdict():
    verdict, error = parse_verdict(json.dumps(VERDICT))
    assert error is None
    assert verdict == Verdict.model_validate(VERDICT)


def test_parse_rejects_wrong_values_and_extra_fields():
    assert parse_verdict(json.dumps({**VERDICT, "severity": "urgent"}))[0] is None
    assert parse_verdict(json.dumps({**VERDICT, "extra": 1}))[0] is None
    assert parse_verdict("not json")[0] is None


def test_every_eval_alert_matches_the_python_schema():
    items = json.loads((ROOT / "data/alerts/eval-set.json").read_text())
    alerts = [Alert.model_validate(item["alert"]) for item in items]
    assert len({a.id for a in alerts}) == len(items)


def test_alert_message_wraps_the_alert_as_data():
    alert = Alert.model_validate(
        {"id": "X", "timestamp": "t", "source": "edr", "rule": {"name": "r", "severity": "low"}}
    )
    text = alert_message(alert)
    assert "<alert>" in text and '"id": "X"' in text and "null" not in text


def test_prompts_are_shared_with_the_typescript_agent():
    assert latest_prompt() == "v2"
    assert load_prompt("v1").startswith("You are a tier 1 SOC analyst")
    assert "<!--" not in load_prompt("v2")


def test_cost_and_fallbacks():
    usage = {
        "input_tokens": 1_000_000,
        "output_tokens": 0,
        "cache_creation_input_tokens": 0,
        "cache_read_input_tokens": 0,
    }
    assert cost_usd("claude-haiku-5-5", usage) == 0.1
    assert supports_fallbacks("claude-opus-5-5") and not supports_fallbacks("claude-haiku-5-5")


def test_api_rejects_an_invalid_alert():
    # No `with` block: the lifespan (which starts the MCP server) does not run.
    response = TestClient(app).post("/triage", json={"alert": {"id": "x"}})
    assert response.status_code == 422
