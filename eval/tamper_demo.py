"""Developer CLI: simulate a rogue DBA altering one audit row, for live tamper-detection demos.

    python eval/tamper_demo.py --list                 # show recent events (seq, session, action)
    python eval/tamper_demo.py --seq 12               # alter event #12, then click "Verify Chain Integrity"

It drops the append-only triggers, mutates one payload in place, and restores
the triggers - exactly what someone with filesystem access to the SQLite file
could do. Verification then reports CHAIN BROKEN AT EVENT #<seq>.
Use "Reset Demo Session" in the UI to continue with a clean chain.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "backend"))

from app.db import DEFAULT_DB_PATH, audit_triggers_present, connect  # noqa: E402
from app.ledger import simulate_rogue_dba_tamper, verify_chain  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=str(DEFAULT_DB_PATH))
    ap.add_argument("--seq", type=int, help="audit_events.seq to alter")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()
    conn = connect(args.db)
    if args.list or args.seq is None:
        for r in conn.execute("SELECT seq, visitor_session_id, action, created_at FROM audit_events ORDER BY seq DESC LIMIT 25"):
            print(f"#{r['seq']:<5} {r['visitor_session_id'][:10]}  {r['action']:<28} {r['created_at']}")
        return 0
    row = conn.execute("SELECT visitor_session_id FROM audit_events WHERE seq = ?", (args.seq,)).fetchone()
    if row is None:
        print(f"No audit event #{args.seq}")
        return 1
    vid = row["visitor_session_id"]
    result = simulate_rogue_dba_tamper(conn, vid, args.seq)
    v = verify_chain(conn, vid)
    print(f"Altered event #{result['tampered_seq']} ({result['action']}); triggers restored: {audit_triggers_present(conn)}")
    print(f"Verification now: {v.status} at event #{v.broken_at_seq} (expected {v.expected_hash and v.expected_hash[:12]}… "
          f"stored {v.stored_hash and v.stored_hash[:12]}…)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
