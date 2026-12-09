# Plans — topics and two queues

Plans hold forward work and the reasoning needed to act on it. Topic files
own detail, decisions owed, done-when conditions, and closing evidence.
Durable contracts and working-system facts belong in `specs/` and `docs/`.

Two files provide the temporal view:

- [`now.md`](now.md) — small items that can be done now, each with completion
  evidence. Draw small steps from a topic rather than queueing a whole project.
- [`later.md`](later.md) — deferred items, small or large, with a condition
  for revisiting them. A deferred item may be promoted or deliberately discarded.

Keep detail in a topic when the queue item cannot hold it. Remove completed
now items; move blocked ones to later. Retire a topic when its work is
implemented or explicitly discarded with a reason, and remove it from this
inventory. History stays in Git.

## Topics

| Topic | What it owns | Disposition |
| --- | --- | --- |
| [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md) | Signed single-use fresh-evidence receipts, the interface-5 bump, and the `userVerified` demand | Portable verifier, both producers, and the Cloudflare verifier landed 2026-12-08; the bump, the seam doc, and the `v5.0.0` tag owed |
| [`snapshot_cache.md`](snapshot_cache.md) | Trigger-backed, model-scoped operation snapshot cache; design and performance evidence | Deferred until consumer scale or measured latency warrants it; queued in later |
