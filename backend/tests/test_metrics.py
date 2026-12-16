import importlib.util
import math
import random
from pathlib import Path

from app.metrics import (bootstrap_ci, fluency_probe, krippendorff_alpha_ordinal, load_context, pilot_summary,
                         weighted_kappa_linear)

BUILD = Path(__file__).resolve().parents[2] / "data" / "authoring" / "build_fixtures.py"


def _independent_alpha():
    spec = importlib.util.spec_from_file_location("build_fixtures", BUILD)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.ordinal_alpha


def test_alpha_perfect_and_matches_independent_implementation():
    assert krippendorff_alpha_ordinal([[0, 0], [1, 1], [2, 2]]) == 1.0
    ref = _independent_alpha()
    rng = random.Random(7)
    for _ in range(25):
        pairs = [(rng.randint(0, 2), rng.randint(0, 2)) for _ in range(20)]
        if len({v for p in pairs for v in p}) < 2:
            continue
        assert math.isclose(krippendorff_alpha_ordinal([list(p) for p in pairs]), ref(pairs), abs_tol=1e-9)


def test_alpha_degenerate_returns_none_not_nan():
    assert krippendorff_alpha_ordinal([[1, 1], [1, 1]]) is None
    assert krippendorff_alpha_ordinal([[1, None]]) is None


def test_weighted_kappa_known_values():
    assert weighted_kappa_linear([(0, 0), (1, 1), (2, 2)]) == 1.0
    assert weighted_kappa_linear([]) is None
    assert weighted_kappa_linear([(1, 1), (1, 1)]) is None
    # Systematic one-step disagreement is penalised but less than maximal disagreement.
    k1 = weighted_kappa_linear([(0, 1), (1, 2), (2, 2), (0, 0)])
    k2 = weighted_kappa_linear([(0, 2), (2, 0), (2, 2), (0, 0)])
    assert k2 < k1 < 1


def test_bootstrap_ci_bounds_ordered_and_reproducible():
    groups = {f"A{i}": [(i % 3, (i + (i % 2)) % 3), (1, 1)] for i in range(10)}
    ci = bootstrap_ci(groups, "alpha")
    assert ci["low"] is not None and -1 <= ci["low"] <= ci["high"] <= 1
    assert bootstrap_ci(groups, "alpha") == ci
    assert bootstrap_ci({"x": [(1, 1)]}, "alpha")["low"] is None  # all resamples degenerate -> no NaN


def test_summary_metrics_have_no_nan(conn):
    s = pilot_summary(load_context(conn, "RUN-FROZEN-V1"))

    def walk(x):
        if isinstance(x, float):
            assert not math.isnan(x) and not math.isinf(x)
        elif isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(s)
    hh = s["agreement"]["human_human"]
    assert 0.65 <= hh["krippendorff_alpha_ordinal"] <= 0.72
    assert s["agreement"]["ai_human"]["abstentions_excluded"] == 1


def test_fluency_pair_delta(conn):
    f = fluency_probe(load_context(conn, "RUN-FROZEN-V1"))
    rows = {r["criterion_id"]: r for r in f["rows"]}
    assert rows["C1"]["delta_levels"] == 1 and rows["C2"]["delta_levels"] == 0
    assert f["bias_detected"]
