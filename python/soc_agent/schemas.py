"""Pydantic versions of the alert and verdict schemas (the Zod schemas in packages/core/src/schemas.ts)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Severity = Literal["low", "medium", "high", "critical"]


class Rule(BaseModel):
    name: str
    severity: Severity


class Host(BaseModel):
    hostname: str
    os: Literal["windows", "linux", "macos"]
    ip: str | None = None


class Process(BaseModel):
    image: str | None = None
    parent_image: str | None = None
    command_line: str


class Network(BaseModel):
    src_ip: str | None = None
    dst_ip: str | None = None
    dst_port: int | None = None
    domain: str | None = None
    bytes_out: int | None = None


class Email(BaseModel):
    sender: str
    subject: str
    attachment: str | None = None
    url: str | None = None


class Alert(BaseModel):
    id: str
    timestamp: str
    source: Literal["edr", "siem", "ids", "email_gateway", "cloud", "dns"]
    rule: Rule
    host: Host | None = None
    user: str | None = None
    process: Process | None = None
    network: Network | None = None
    email: Email | None = None
    details: str | None = None


class Technique(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(description="ATT&CK id, e.g. T1059.001")
    name: str


class Verdict(BaseModel):
    """Also sent to Claude as the structured output schema: every field is required."""

    model_config = ConfigDict(extra="forbid")
    verdict: Literal["true_positive", "false_positive"]
    severity: Severity
    confidence: Literal["low", "medium", "high"]
    attack_technique: Technique | None = Field(description="Null when the activity is benign")
    summary: str = Field(description="One or two sentences for the analyst")
    reasoning: str = Field(description="Why this verdict, citing the evidence")
    recommended_actions: list[str]
    sources: list[str] = Field(
        description="Ids of the knowledge passages and tool results used, e.g. attack:T1059.001, sigma:<id>, "
        "runbook:<slug>, tool:lookup_ip"
    )
    case_id: str | None = Field(description="Id returned by create_case, or null")
