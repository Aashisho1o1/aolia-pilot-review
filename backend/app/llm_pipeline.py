"""Scorer / Blind Critic / Narrow Entailment pipeline, output validation, and run ingestion.

Prompt architecture
-------------------
* The static prefix (AGENTS.md + locked rubric + descriptors + boundary
  examples + sub-criteria) comes first and is identical across artifacts, so
  providers can cache it. The per-call suffix carries the criterion selector
  and the numbered artifact inside ``<artifact>`` tags.
* One call per criterion (C1 and C2 separately). HUMAN_ONLY criteria are
  never sent to a model.
* The Critic prompt never includes Scorer output; the entailment check sees
  only the sub-criterion text and the cited sentences.
* LLM calls are made with zero tools. Outputs are parsed, schema-validated,
  then validated against the artifact (sentence/section IDs) and rubric
  (complete sub-criteria). One bounded retry feeds the validation error back;
  a second failure yields VALIDATION_FAILED -> NEEDS_HUMAN. Nothing is coerced.

Run ingestion
-------------
``ingest_run`` turns a stored run JSON (frozen replay or live) into
``inference_runs`` + ``ai_proposals`` rows. Levels, self-consistency,
citation status, and injection flags are all recomputed here by code; the
run file only supplies raw model observations.
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from string import Template
from typing import Any, Callable, Protocol

from pydantic import ValidationError

from .db import transaction
from .injection_detector import scan_sentences
from .level_rules import compute_level, find_criterion
from .schemas import CriterionModelOutput, EntailmentOutput
from .segmentation import render_numbered, sha256_canonical, sha256_hex

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"
PROMPT_ROLES = ("scorer", "critic", "entailment")
SPLIT_MARKER = "=== CRITERION UNDER EVALUATION ==="


# --------------------------------------------------------------------------- #
# Templates & rendering
# --------------------------------------------------------------------------- #
def load_template(role: str) -> str:
    return (PROMPTS_DIR / f"{role}_v1.txt").read_text(encoding="utf-8")


def template_hashes() -> dict[str, str]:
    return {role: sha256_hex(load_template(role)) for role in PROMPT_ROLES}


def combined_template_hash() -> str:
    return sha256_canonical(template_hashes())


def build_rubric_prefix(rubric: dict[str, Any]) -> str:
    """Deterministic text rendering of the locked rubric (cache-stable prefix)."""
    lines = [
        f"Learning goal {rubric['learning_goal_code']}. Program benchmark level: {rubric['program_benchmark_level']}.",
        "Expected sections: " + "; ".join(f"{s['section_id']} = {s['title']}" for s in rubric["expected_sections"]),
        "",
    ]
    for c in rubric["criteria"]:
        lines.append(f"--- {c['criterion_id']}: {c['title']} [modality: {c['modality']}] ---")
        if c["modality"] != "TEXT_ASSESSABLE":
            lines.append("HUMAN_ONLY: never scored by AI.")
            lines.append("")
            continue
        for level in ("DOES_NOT_MEET", "MEETS", "EXCEEDS"):
            lines.append(f"{level}: {c['level_descriptors'][level]}")
        lines.append("Sub-criteria:")
        for s in c["sub_criteria"]:
            lines.append(f"  {s['sub_criterion_id']} [{s['role']}] {s['text']}")
        lines.append(f"Level rule ({c['level_rule']['rule_id']}, applied by code): {c['level_rule']['description']}")
        for b in c["boundary_examples"]:
            lines.append(f"Boundary example for {b['sub_criterion_id']}:")
            lines.append(f"  Not met: {b['does_not_meet_side']}")
            lines.append(f"  Met: {b['meets_side']}")
        lines.append("")
    return "\n".join(lines).rstrip()


def build_criterion_block(criterion: dict[str, Any]) -> str:
    subs = ", ".join(s["sub_criterion_id"] for s in criterion["sub_criteria"])
    return (
        f"Evaluate criterion {criterion['criterion_id']} ({criterion['title']}) only.\n"
        f"Return exactly one sub_judgment for each of: {subs}."
    )


@dataclass(frozen=True)
class RenderedPrompt:
    system: str   # cache-stable prefix
    user: str     # criterion + artifact suffix

    @property
    def sha256(self) -> str:
        return sha256_hex(self.system + "\n" + self.user)


def render_criterion_prompt(role: str, *, agents_md: str, agents_md_sha256: str, rubric: dict[str, Any],
                            rubric_sha256: str, criterion: dict[str, Any], artifact: dict[str, Any]) -> RenderedPrompt:
    if role not in ("scorer", "critic"):
        raise ValueError(role)
    text = Template(load_template(role)).substitute(
        agents_md=agents_md.rstrip(),
        agents_md_sha256=agents_md_sha256,
        rubric_id=rubric["rubric_id"],
        rubric_sha256=rubric_sha256,
        rubric_prefix=build_rubric_prefix(rubric),
        criterion_block=build_criterion_block(criterion),
        artifact_ref=artifact["anon_code"],
        artifact_numbered=render_numbered(artifact["sections"], artifact["sentences"]).rstrip(),
    )
    head, sep, tail = text.partition(SPLIT_MARKER)
    if not sep:
        raise RuntimeError(f"{role} template lacks split marker")
    return RenderedPrompt(system=head.rstrip() + "\n", user=sep + tail)


def render_entailment_prompt(sub_criterion: dict[str, Any], cited: list[dict[str, str]]) -> RenderedPrompt:
    text = Template(load_template("entailment")).substitute(
        sub_criterion_id=sub_criterion["sub_criterion_id"],
        sub_criterion_text=sub_criterion["text"],
        cited_sentences="\n".join(f"[{s['id']}] {s['text']}" for s in cited),
    )
    return RenderedPrompt(system="You answer one narrow evidence question and return JSON only.\n", user=text)


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
@dataclass
class ValidationResult:
    ok: bool
    output: CriterionModelOutput | None
    errors: list[str] = field(default_factory=list)
    requires_human: bool = False


_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def parse_json_object(raw: str) -> dict[str, Any]:
    text = _FENCE_RE.sub("", raw.strip())
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("No JSON object found in model output.")
    obj = json.loads(text[start:end + 1])
    if not isinstance(obj, dict):
        raise ValueError("Model output JSON is not an object.")
    return obj


def _provider_error_text(exc: Exception) -> str:
    """Error class and HTTP status only; SDK messages can echo request content (prompts contain student text)."""
    status = getattr(exc, "status_code", None)
    return f"{type(exc).__name__}" + (f" status={status}" if status is not None else "")


def safe_validation_summary(exc: ValidationError) -> str:
    """Field paths, error types and messages only. Never the offending input, which may quote student text."""
    parts = [f"{'.'.join(str(x) for x in e.get('loc', ()))}: {e.get('type')} ({e.get('msg')})"
             for e in exc.errors(include_input=False, include_url=False)]
    return "; ".join(parts)[:600]


def validate_model_output(raw: str | dict[str, Any], artifact: dict[str, Any], criterion: dict[str, Any]) -> ValidationResult:
    """Schema validation + server-side evidence checks against the artifact and rubric."""
    try:
        obj = parse_json_object(raw) if isinstance(raw, str) else raw
        out = CriterionModelOutput.model_validate(obj)
    except ValidationError as exc:
        return ValidationResult(ok=False, output=None, errors=[f"schema: {safe_validation_summary(exc)}"])
    except ValueError as exc:  # our own parse messages only (no model text)
        return ValidationResult(ok=False, output=None, errors=[f"schema: {exc}".replace("\n", " ")[:600]])

    errors: list[str] = []
    if out.criterion_id != criterion["criterion_id"]:
        errors.append(f"criterion_id {out.criterion_id!r} != expected {criterion['criterion_id']!r}")
    expected = [s["sub_criterion_id"] for s in criterion["sub_criteria"]]
    got = [s.sub_criterion_id for s in out.sub_judgments]
    dupes = sorted({g for g in got if got.count(g) > 1})
    if dupes:
        errors.append(f"duplicate sub_criterion_id(s): {dupes}")
    missing = sorted(set(expected) - set(got))
    extra = sorted(set(got) - set(expected))
    if missing:
        errors.append(f"missing sub_criterion_id(s): {missing}")
    if extra:
        errors.append(f"unknown sub_criterion_id(s): {extra}")

    sentence_ids = {s["id"] for s in artifact["sentences"]}
    section_ids = [s["section_id"] for s in artifact["sections"]]
    for i, sj in enumerate(out.sub_judgments):
        bad_s = [c for c in sj.cited_sentence_ids if c not in sentence_ids]
        if bad_s:
            errors.append(f"sub_judgments[{i}].cited_sentence_ids contains unknown sentence id(s) {bad_s}")
        bad_sec = [s for s in sj.sections_examined if s not in section_ids]
        if bad_sec:
            errors.append(
                f"sub_judgments[{i}].sections_examined contains unknown section_id(s) {bad_sec} "
                f"(artifact sections: {', '.join(section_ids)})"
            )
    requires_human = any(sj.evidence_type == "HOLISTIC" for sj in out.sub_judgments)
    if errors:
        return ValidationResult(ok=False, output=None, errors=errors)
    return ValidationResult(ok=True, output=out, errors=[], requires_human=requires_human)


def missing_expected_sections(artifact: dict[str, Any], rubric: dict[str, Any]) -> list[dict[str, str]]:
    present = {s["section_id"] for s in artifact["sections"]}
    return [s for s in rubric["expected_sections"] if s["section_id"] not in present]


# --------------------------------------------------------------------------- #
# Providers (zero tools; JSON-only responses)
# --------------------------------------------------------------------------- #
class ProviderError(RuntimeError):
    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind  # TIMEOUT | REFUSAL | API_ERROR


class Provider(Protocol):
    name: str
    model: str

    def complete(self, prompt: RenderedPrompt, temperature: float, history: list[dict[str, str]] | None = None) -> str: ...


class _Throttle:
    def __init__(self, min_interval_sec: float):
        self.min_interval = min_interval_sec
        self._last = 0.0

    def wait(self) -> None:
        delta = time.monotonic() - self._last
        if delta < self.min_interval:
            time.sleep(self.min_interval - delta)
        self._last = time.monotonic()


class OpenAIProvider:
    name = "openai"

    def __init__(self, model: str, timeout_sec: float = 60.0, min_interval_sec: float = 0.25):
        from openai import OpenAI  # imported lazily so frozen mode needs no SDK config

        self.model = model
        self._client = OpenAI(timeout=timeout_sec, max_retries=2)
        self._throttle = _Throttle(min_interval_sec)

    def complete(self, prompt: RenderedPrompt, temperature: float, history: list[dict[str, str]] | None = None) -> str:
        import openai

        self._throttle.wait()
        messages = [{"role": "system", "content": prompt.system}, {"role": "user", "content": prompt.user}]
        messages += history or []
        try:
            resp = self._client.chat.completions.create(
                model=self.model, temperature=temperature, messages=messages,
                response_format={"type": "json_object"},
            )
        except openai.APITimeoutError as exc:
            raise ProviderError("TIMEOUT", _provider_error_text(exc)) from exc
        except openai.APIError as exc:
            raise ProviderError("API_ERROR", _provider_error_text(exc)) from exc
        choice = resp.choices[0]
        if getattr(choice.message, "refusal", None):
            raise ProviderError("REFUSAL", choice.message.refusal)
        return choice.message.content or ""


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, model: str, timeout_sec: float = 60.0, min_interval_sec: float = 0.25):
        import anthropic

        self.model = model
        self._client = anthropic.Anthropic(timeout=timeout_sec, max_retries=2)
        self._throttle = _Throttle(min_interval_sec)

    def complete(self, prompt: RenderedPrompt, temperature: float, history: list[dict[str, str]] | None = None) -> str:
        import anthropic

        self._throttle.wait()
        messages = [{"role": "user", "content": prompt.user}] + (history or [])
        try:
            resp = self._client.messages.create(
                model=self.model,
                max_tokens=2000,
                temperature=temperature,
                # Cache the static AGENTS.md + rubric prefix across artifacts.
                system=[{"type": "text", "text": prompt.system, "cache_control": {"type": "ephemeral"}}],
                messages=messages,
            )
        except anthropic.APITimeoutError as exc:
            raise ProviderError("TIMEOUT", _provider_error_text(exc)) from exc
        except anthropic.APIError as exc:
            raise ProviderError("API_ERROR", _provider_error_text(exc)) from exc
        if resp.stop_reason == "refusal":
            raise ProviderError("REFUSAL", "model refused")
        return "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")


DEFAULT_MODELS = {"openai": "gpt-4.1-mini", "anthropic": "claude-haiku-5-5"}


def make_provider(provider: str, model: str | None = None) -> Provider:
    if provider == "openai":
        if not os.environ.get("OPENAI_API_KEY"):
            raise RuntimeError("OPENAI_API_KEY is not set")
        return OpenAIProvider(model or DEFAULT_MODELS["openai"])
    if provider == "anthropic":
        if not os.environ.get("ANTHROPIC_API_KEY"):
            raise RuntimeError("ANTHROPIC_API_KEY is not set")
        return AnthropicProvider(model or DEFAULT_MODELS["anthropic"])
    raise ValueError(f"Unknown provider {provider!r}")


# --------------------------------------------------------------------------- #
# Live calls
# --------------------------------------------------------------------------- #
def call_with_validation(provider: Provider, prompt: RenderedPrompt, temperature: float,
                         artifact: dict[str, Any], criterion: dict[str, Any]) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """One call plus at most one retry that feeds the validation error back."""
    attempt_log: list[dict[str, Any]] = []
    history: list[dict[str, str]] = []
    for attempt in (1, 2):
        try:
            raw = provider.complete(prompt, temperature, history)
        except ProviderError as exc:
            attempt_log.append({"attempt": attempt, "result": exc.kind if exc.kind in ("TIMEOUT", "REFUSAL") else "VALIDATION_FAILED",
                                "error": f"{exc.kind}: {str(exc)[:200]}"})
            if exc.kind in ("TIMEOUT", "REFUSAL"):
                return None, attempt_log
            continue
        result = validate_model_output(raw, artifact, criterion)
        if result.ok and result.output is not None:
            attempt_log.append({"attempt": attempt, "result": "OK", "error": None})
            return result.output.model_dump(), attempt_log
        err = "; ".join(result.errors)[:600]
        attempt_log.append({"attempt": attempt, "result": "VALIDATION_FAILED", "error": err})
        history = [
            {"role": "assistant", "content": raw[:4000]},
            {"role": "user", "content": f"Your output failed validation: {err}\nReturn a corrected JSON object only."},
        ]
    return None, attempt_log


def call_entailment(provider: Provider, sub_criterion: dict[str, Any], cited: list[dict[str, str]]) -> tuple[str, str]:
    prompt = render_entailment_prompt(sub_criterion, cited)
    try:
        raw = provider.complete(prompt, 0.0)
        out = EntailmentOutput.model_validate(parse_json_object(raw))
        return out.result, out.note
    except (ProviderError, ValueError, ValidationError) as exc:
        return "ERROR", f"entailment check unavailable: {type(exc).__name__}"


def run_live(*, scorer: Provider, critic: Provider, cycle_fixture: dict[str, Any], artifacts: list[dict[str, Any]],
             frozen_reference_run: dict[str, Any], artifact_ids: list[str] | None = None,
             progress: Callable[[str], None] = lambda _m: None) -> dict[str, Any]:
    """Execute Scorer (k=3) + Blind Critic + entailment on server-side fixtures.

    Calibration-anchor proposals are deliberately flawed by design and are
    therefore copied from the frozen reference run instead of being generated.
    """
    rv = cycle_fixture["rubric_version"]
    rubric, rubric_sha = rv["rubric"], rv["sha256_hash"]
    cycle = next(c for c in cycle_fixture["cycles"] if c["id"] == rv["cycle_id"])
    anchors = {r["artifact_id"] for r in frozen_reference_run["records"] if r.get("synthetic_anchor_proposal")}
    targets = [a for a in artifacts if a["cycle_id"] == cycle["id"] and (artifact_ids is None or a["id"] in artifact_ids)]
    records: list[dict[str, Any]] = []
    for art in targets:
        if art["id"] in anchors:
            records += [r for r in frozen_reference_run["records"] if r["artifact_id"] == art["id"]]
            continue
        for crit in rubric["criteria"]:
            if crit["modality"] != "TEXT_ASSESSABLE":
                records.append({"artifact_id": art["id"], "criterion_id": crit["criterion_id"], "modality_route": "HUMAN_ONLY",
                                "synthetic_anchor_proposal": False, "operational_status": "HUMAN_ONLY_SKIPPED",
                                "skip_reason": "Criterion modality is HUMAN_ONLY; routed to faculty before any model call."})
                continue
            progress(f"{art['id']}/{crit['criterion_id']}")
            kw = dict(agents_md=cycle["agents_md_text"], agents_md_sha256=cycle["agents_md_sha256"], rubric=rubric,
                      rubric_sha256=rubric_sha, criterion=crit, artifact=art)
            sp, cp = render_criterion_prompt("scorer", **kw), render_criterion_prompt("critic", **kw)
            scorer_runs = []
            for idx, temp in ((1, 0.0), (2, 0.3), (3, 0.3)):
                out, log = call_with_validation(scorer, sp, temp, art, crit)
                scorer_runs.append({"run_index": idx, "temperature": temp, "attempt_log": log, "output": out})
            c_out, c_log = call_with_validation(critic, cp, 0.0, art, crit)
            entailment = []
            run1 = scorer_runs[0]["output"]
            if run1:
                by_id = {s["id"]: s for s in art["sentences"]}
                for sj in run1["sub_judgments"]:
                    if sj["verdict"] != "OBSERVED":
                        continue
                    sub = next(s for s in crit["sub_criteria"] if s["sub_criterion_id"] == sj["sub_criterion_id"])
                    res, note = call_entailment(critic, sub, [by_id[c] for c in sj["cited_sentence_ids"]])
                    entailment.append({"sub_criterion_id": sj["sub_criterion_id"], "cited_sentence_ids": sj["cited_sentence_ids"],
                                       "result": res, "note": note})
            records.append({"artifact_id": art["id"], "criterion_id": crit["criterion_id"], "modality_route": "AI_ELIGIBLE",
                            "synthetic_anchor_proposal": False, "scorer_runs": scorer_runs,
                            "critic": {"temperature": 0.0, "attempt_log": c_log, "output": c_out},
                            "entailment": entailment})
    templates = template_hashes()
    return {
        "run_id": f"RUN-LIVE-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:6]}",
        "mode": "LIVE_API",
        "provenance_label": "LIVE_MODEL_OUTPUT",
        "provenance_note": "Captured from live API calls on synthetic fixtures. Calibration-anchor proposals are copied from the frozen run because they are deliberately flawed by design.",
        "cycle_id": cycle["id"],
        "rubric_version_id": rv["id"],
        "rubric_sha256": rubric_sha,
        "agents_md_sha256": cycle["agents_md_sha256"],
        "scorer_model_id": f"{scorer.name}:{scorer.model}",
        "critic_model_id": f"{critic.name}:{critic.model}",
        "entailment_model_id": f"{critic.name}:{critic.model}",
        "decoding": {"scorer_run1_temperature": 0.0, "scorer_runs_2_3_temperature": 0.3,
                     "critic_temperature": 0.0, "entailment_temperature": 0.0, "k": 3},
        "prompt_template_sha256_by_role": templates,
        "prompt_template_sha256": sha256_canonical(templates),
        "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "records": records,
    }


# --------------------------------------------------------------------------- #
# Ingestion: run JSON -> inference_runs + ai_proposals
# --------------------------------------------------------------------------- #
class RunIntegrityError(RuntimeError):
    pass


def proposal_id_for(run_id: str, artifact_id: str, criterion_id: str) -> str:
    """Opaque, deterministic proposal id (does not reveal which artifact is an anchor)."""
    return "P-" + sha256_hex(f"{run_id}|{artifact_id}|{criterion_id}")[:12].upper()


_FINAL_RESULT_TO_STATUS = {"OK": "OK", "VALIDATION_FAILED": "VALIDATION_FAILED", "TIMEOUT": "TIMEOUT", "REFUSAL": "REFUSAL"}


def _load_artifact_dicts(conn: sqlite3.Connection, cycle_id: str) -> dict[str, dict[str, Any]]:
    rows = conn.execute("SELECT * FROM artifacts WHERE cycle_id = ?", (cycle_id,)).fetchall()
    return {r["id"]: {"id": r["id"], "anon_code": r["anon_code"], "content_sha256": r["content_sha256"],
                      "sections": json.loads(r["sections_json"]), "sentences": json.loads(r["sentences_json"])}
            for r in rows}


def ingest_run(conn: sqlite3.Connection, run: dict[str, Any], *, allow_template_drift: bool = False) -> dict[str, Any]:
    """Validate a stored run against the locked rubric/templates and insert proposals.

    Idempotent per run_id (returns early if already ingested).
    """
    if conn.execute("SELECT 1 FROM inference_runs WHERE id = ?", (run["run_id"],)).fetchone():
        return {"run_id": run["run_id"], "already_ingested": True}

    rv = conn.execute("SELECT * FROM rubric_versions WHERE id = ?", (run["rubric_version_id"],)).fetchone()
    if rv is None or rv["sha256_hash"] != run["rubric_sha256"]:
        raise RunIntegrityError("Run rubric hash does not match the locked rubric in the database.")
    cycle = conn.execute("SELECT * FROM cycles WHERE id = ?", (run["cycle_id"],)).fetchone()
    if cycle is None or cycle["agents_md_sha256"] != run["agents_md_sha256"]:
        raise RunIntegrityError("Run AGENTS.md hash does not match the cycle policy.")
    current_templates = combined_template_hash()
    drift = current_templates != run["prompt_template_sha256"]
    if drift and not allow_template_drift:
        raise RunIntegrityError("Prompt templates changed since this run was recorded (hash drift).")

    rubric = json.loads(rv["rubric_json"])
    artifacts = _load_artifact_dicts(conn, run["cycle_id"])
    stats = {"run_id": run["run_id"], "proposals": 0, "validation_failed": 0, "injection_flagged": 0,
             "human_only": 0, "template_drift": drift}

    with transaction(conn):
        conn.execute(
            """INSERT INTO inference_runs (id, cycle_id, rubric_version_id, rubric_sha256, agents_md_sha256, mode,
                   scorer_model_id, critic_model_id, prompt_template_sha256, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (run["run_id"], run["cycle_id"], run["rubric_version_id"], run["rubric_sha256"], run["agents_md_sha256"],
             run["mode"], run["scorer_model_id"], run["critic_model_id"], run["prompt_template_sha256"], run["created_at"]),
        )
        for rec in run["records"]:
            art = artifacts.get(rec["artifact_id"])
            if art is None:
                raise RunIntegrityError(f"Run references unknown artifact {rec['artifact_id']}")
            criterion = find_criterion(rubric, rec["criterion_id"])
            injection = scan_sentences(art["sentences"])
            pid = proposal_id_for(run["run_id"], rec["artifact_id"], rec["criterion_id"])
            stats["proposals"] += 1
            stats["injection_flagged"] += int(injection.detected)

            if criterion["modality"] != "TEXT_ASSESSABLE" or rec["modality_route"] == "HUMAN_ONLY":
                stats["human_only"] += 1
                conn.execute(
                    """INSERT INTO ai_proposals (id, run_id, artifact_id, criterion_id, modality_route, operational_status,
                           scorer_subs_json, scorer_k3_levels_json, self_consistent, code_computed_level,
                           injection_detected, injection_matches_json, citation_status, rendered_prompt_sha256)
                       VALUES (?, ?, ?, ?, 'HUMAN_ONLY', 'HUMAN_ONLY_SKIPPED', '[]', '[]', 1, 'NEEDS_HUMAN', ?, ?, 'NOT_APPLICABLE', ?)""",
                    (pid, run["run_id"], rec["artifact_id"], rec["criterion_id"], int(injection.detected),
                     json.dumps(injection.matches_json()),
                     sha256_canonical({"not_rendered": "HUMAN_ONLY", "artifact_sha256": art["content_sha256"],
                                       "criterion_id": rec["criterion_id"]})),
                )
                continue

            # --- Scorer runs (k=3): re-validate every stored output ---------------------
            run_levels: list[str] = []
            run_subs: list[list[dict[str, Any]] | None] = []
            run1_valid = False
            for sr in rec["scorer_runs"]:
                final = sr["attempt_log"][-1]["result"] if sr["attempt_log"] else "VALIDATION_FAILED"
                subs = None
                if sr["output"] is not None and final == "OK":
                    vr = validate_model_output(sr["output"], art, criterion)
                    if vr.ok and vr.output is not None:
                        subs = [s.model_dump() for s in vr.output.sub_judgments]
                run_subs.append(subs)
                run_levels.append(compute_level(criterion, subs))
                if sr["run_index"] == 1:
                    run1_valid = subs is not None
                    run1_final = final
                    run1_output = sr["output"] if subs is not None else None
                    run1_log = sr["attempt_log"]

            if run1_valid:
                op_status = "OK"
            else:
                op_status = _FINAL_RESULT_TO_STATUS.get(run1_final, "VALIDATION_FAILED")
                if op_status == "OK":
                    op_status = "VALIDATION_FAILED"  # stored output did not survive re-validation
                stats["validation_failed"] += 1

            code_level = run_levels[0]
            self_consistent = len(set(run_levels)) == 1

            # --- Blind critic -----------------------------------------------------------
            critic_subs = None
            critic_meta: dict[str, Any] = {}
            c = rec.get("critic") or {}
            c_final = c.get("attempt_log", [{}])[-1].get("result") if c.get("attempt_log") else None
            if c.get("output") is not None and c_final == "OK":
                cvr = validate_model_output(c["output"], art, criterion)
                if cvr.ok and cvr.output is not None:
                    critic_subs = [s.model_dump() for s in cvr.output.sub_judgments]
                    critic_meta = {"nearest_alternative_level": cvr.output.nearest_alternative_level,
                                   "what_would_change_it": cvr.output.what_would_change_it,
                                   "injection_observed_by_model": cvr.output.injection_observed_by_model}
            critic_meta["operational_status"] = "OK" if critic_subs is not None else "VALIDATION_FAILED"
            critic_level = compute_level(criterion, critic_subs)

            # --- Entailment: must cover every OBSERVED sub in run 1 ---------------------
            entailment = list(rec.get("entailment", []))
            if run1_valid:
                covered = {e["sub_criterion_id"] for e in entailment}
                for sj in run_subs[0] or []:
                    if sj["verdict"] == "OBSERVED" and sj["sub_criterion_id"] not in covered:
                        entailment.append({"sub_criterion_id": sj["sub_criterion_id"],
                                           "cited_sentence_ids": sj["cited_sentence_ids"],
                                           "result": "ERROR", "note": "No entailment check recorded."})

            rendered = render_criterion_prompt(
                "scorer", agents_md=cycle["agents_md_text"], agents_md_sha256=cycle["agents_md_sha256"],
                rubric=rubric, rubric_sha256=rv["sha256_hash"], criterion=criterion,
                artifact={**art, "anon_code": art["anon_code"]},
            )
            conn.execute(
                """INSERT INTO ai_proposals (id, run_id, artifact_id, criterion_id, modality_route, operational_status,
                       scorer_subs_json, scorer_k3_levels_json, self_consistent, code_computed_level,
                       nearest_alternative_level, what_would_change_it, critic_subs_json, critic_computed_level,
                       entailment_results_json, injection_detected, injection_matches_json, citation_status,
                       rendered_prompt_sha256, scorer_k3_subs_json, attempt_log_json, critic_meta_json,
                       scorer_injection_observed, synthetic_anchor_proposal)
                   VALUES (?, ?, ?, ?, 'AI_ELIGIBLE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    pid, run["run_id"], rec["artifact_id"], rec["criterion_id"], op_status,
                    json.dumps(run_subs[0] or []), json.dumps(run_levels), int(self_consistent),
                    code_level if run1_valid else "NEEDS_HUMAN",
                    run1_output["nearest_alternative_level"] if run1_output else None,
                    run1_output["what_would_change_it"] if run1_output else None,
                    json.dumps(critic_subs) if critic_subs is not None else None,
                    critic_level,
                    json.dumps(entailment),
                    int(injection.detected), json.dumps(injection.matches_json()),
                    "VERIFIED" if run1_valid else "UNVERIFIED",
                    rendered.sha256,
                    json.dumps([s or [] for s in run_subs[1:]]),
                    json.dumps(run1_log),
                    json.dumps(critic_meta),
                    int(bool(run1_output and run1_output.get("injection_observed_by_model"))),
                    int(bool(rec.get("synthetic_anchor_proposal"))),
                ),
            )
    return stats


def load_run_file(path: str | Path) -> dict[str, Any]:
    return json.loads(Path(path).read_text(encoding="utf-8"))
