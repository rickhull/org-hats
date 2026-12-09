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
| [`activation_evidence.md`](activation_evidence.md) | Replacing host-asserted evidence in the activation lifecycle; shape options and the consumer re-review | Request receipt released in `v5.1.0` + `cloudflare-v0.25.0`; the federated accept keeps the A16 exception, deferred with a trigger in [`later.md`](later.md). Preferred replacement: combined exchange-and-activate; token fallback |
| [`snapshot_cache.md`](snapshot_cache.md) | Trigger-backed, model-scoped operation snapshot cache; design and performance evidence | Deferred until consumer scale or measured latency warrants it; queued in later |
