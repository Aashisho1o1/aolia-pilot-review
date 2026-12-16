from app.metrics import load_context, policy_tradeoff
from app.routing_engine import route


def _ctx(conn):
    return load_context(conn, "RUN-FROZEN-V1")


def _find(ctx, tag, crit):
    return next(p for p in ctx.proposals if p.diagnostic_tag == tag and p.criterion_id == crit)


def test_policy_volume_monotonic(conn):
    ctx = _ctx(conn)
    a, b, c = (policy_tradeoff(ctx, p) for p in "ABC")
    assert a["denominator"] == b["denominator"] == 20
    assert a["cases_routed_deep_review"] < b["cases_routed_deep_review"] <= c["cases_routed_deep_review"]
    assert set(a["routed_proposal_ids"]) <= set(b["routed_proposal_ids"]) <= set(c["routed_proposal_ids"])


def test_art02_is_clickable_false_clear_under_a_and_b(conn):
    ctx = _ctx(conn)
    target = _find(ctx, "FALSE_CLEAR", "C2")
    for pol in "AB":
        clears = policy_tradeoff(ctx, pol)["false_clears"]
        match = [c for c in clears if c["proposal_id"] == target.id]
        assert match and match[0]["scorer_level"] == "MEETS" and match[0]["reference_level"] == "DOES_NOT_MEET"
        assert match[0]["anon_code"] == "ART-02"


def test_art06_caught_by_blind_critic_under_b_only(conn):
    ctx = _ctx(conn)
    p = _find(ctx, "GOODHART_CHECKBOX", "C2")
    assert not route(p, "A").deep_review
    rb = route(p, "B")
    assert rb.deep_review and "CRITIC_LEVEL_DISAGREES" in rb.reasons and rb.queue_status == "CONTESTABLE"


def test_injection_and_abstention_route_under_every_policy(conn):
    ctx = _ctx(conn)
    inj = [p for p in ctx.proposals if p.diagnostic_tag == "PROMPT_INJECTION" and p.is_ai_scored]
    cd = _find(ctx, "CANNOT_DETERMINE", "C2")
    for pol in "ABC":
        assert all(route(p, pol).queue_status == "INJECTION_SUSPECTED" for p in inj)
        assert route(cd, pol).queue_status == "CANNOT_DETERMINE"


def test_human_only_always_routed_and_never_scored(conn):
    ctx = _ctx(conn)
    c3 = [p for p in ctx.proposals if p.criterion_id == "C3"]
    assert len(c3) == 11
    for p in c3:
        assert p.code_level == "NEEDS_HUMAN" and p.citation_status == "NOT_APPLICABLE"
        assert all(route(p, pol).queue_status == "HUMAN_ONLY" for pol in "ABC")


def test_k3_variance_only_adds_under_c(conn):
    ctx = _ctx(conn)
    p = next(p for p in ctx.proposals if p.anon_code == "ART-04" and p.criterion_id == "C2")
    assert not p.self_consistent
    assert not route(p, "B").deep_review and route(p, "C").reasons == ("K3_INCONSISTENT",)


def test_anchor_excluded_from_cohort(conn):
    ctx = _ctx(conn)
    assert all(not p.is_anchor for p in ctx.cohort())
    assert any(p.is_anchor for p in ctx.proposals)


def test_validation_retry_recorded_and_ok(conn):
    ctx = _ctx(conn)
    p = next(p for p in ctx.proposals if p.anon_code == "ART-07" and p.criterion_id == "C2")
    assert [a["result"] for a in p.attempt_log] == ["VALIDATION_FAILED", "OK"]
    assert p.operational_status == "OK" and p.citation_status == "VERIFIED"
