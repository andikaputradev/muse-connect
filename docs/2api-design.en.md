# 2API v2 Backend Design

[Bahasa Indonesia](2api-design.md) | [English](2api-design.en.md)

## Establishing a Baseline

Incremental extensions in v0.6.0: Retain the three sets of `/v1` protocol request normalization, `Transcript` incremental synchronization and character budget, `<muse_tool>` text protocol, side-branch attribution, and `MessageRouter.send_from_web` reply attribution records. Upstream continues to use the official `muse-cli` and SDK, while deployers use their own Muse Cookie; the outbound proxy continues to be managed by the existing `ProxyManager`. All new fields are optional, and switches and limits continue to use `api` section hot updates from `RuntimeSettingsManager`.

Files retain the local data directory and `StateStore`; volume and quota limits are enforced upon ingestion; references are uniformly expanded into prompts. Tool parameters are validated before the response is sent to the client; correction requests continue on the current branch. Explicit sessions are addressed by key and logical ID; if no ID is provided, the original fingerprint match is used. The entry lock serializes rounds within the same session; after the client disconnects, the original task completes the processing. Automatic backoff is used only for operations that have not yet entered the sending phase.

## Session: One Mapping, One Entry Lock

The `compat:sessions` of SQLite `kv_state` is still a JSON object with the key `conversation_key`. The key of a persistent record is derived from the API key fingerprint and logical ID; the `ephemeral:<random value>` key is used only for crash recovery during temporary rounds. The record structure is as follows (at time UTC):

```json
{
  "<conversation_key>": {
    "conversation_key": "<conversation_key>",
    "conversation_id": "release-notes:2026-12",
    "owner": "<API key fingerprint>",
    "session_id": "<Muse side-chat ID; null for main chat>",
    "mode": "side",
    "owned": true,
    "title": "Release steps",
    "client": "Claude Code",
    "model": "muse-side",
    "protocol": "anthropic",
    "created_at": "2026-12-10T00:00:00Z",
    "last_used_at": "2026-12-10T00:00:30Z",
    "expires_at": "2026-12-13T00:00:30Z",
    "turns": 1,
    "rebuilds": 0,
    "synced": 1,
    "prefix_hash": "<client-synced message digest>",
    "reply_hash": "<assistant reply digest>",
    "reply_count": 1,
    "tools_hash": "<tool prompt digest for this turn>",
    "system_hash": "<system prompt digest>"
  }
}
```

- Added `conversation_id`, `owner`, `rebuilds`, and `expires_at`. `rebuilds` now represents the number of rebuilds in the new branch; `expires_at` is a snapshot calculated based on the idle period at the time of write, and is calculated during read operations by combining `last_used_at` with the current period; hot updates take effect immediately. `0` hours corresponds to `null`. The historical body text remains on the client and in Muse, while the index retains a synchronized summary.
- When a v0.6.0 record matching an old fingerprint is encountered for the first time, retrieve the original branch from its entry lock, complete the ownership assignment, and migrate the index key. Requests that omit the logical ID are still matched against the old fingerprint, and the ID issued by the server can be explicitly returned in the next round. If an explicit ID already has a mapping, it is sent within the same Muse thread even if the complete history has changed.
- Entry locks are assigned based on the session index key; keys with the same value wait in the order `asyncio.Lock`, FIFO, and if the lock is not acquired within the time limit, a 409 error is returned. Creation, round-robin commits, and deletion all hold an entry lock; when deleting or binding an existing Muse branch, the lock for that Muse thread is also held. Scheduled cleanup skips already occupied entries. The storage write lock protects only read-and-write operations on the index.
- Before the request begins transmission, mark the index entry as unsynchronized; after successfully parsing the response, commit the new digest and round number. HTTP When the client disconnects, the standalone round task continues to execute, records the state, and releases the lock and concurrency quota at `finally`. If it is confirmed that the reused side branch has disappeared or an explicit thread rejection is received during the send phase, the task may be rebuilt at most once. If an error occurs during the read-response phase, the fact that a send attempt was made in this round is retained, and the decision on the next step is left to the client.

## Documents: Track upon receipt; retrieve after expiration

`compat:files` is a single JSON index within the same repository: `files` stores ownership, display name, type, purpose, number of bytes uploaded, SHA–256, and time by ID. Upon expiration, the blob and file metadata are removed; only the mapping from ID to key fingerprint is retained in `expired` to distinguish the owner’s expired references from other invisible IDs. The normalized UTF-8 bytes are located at `<data_dir>/compat_files/<id>.txt`; systems with permission bits are created at `0600`; the hash corresponds to these bytes. Simulation runs use an in-memory index and `compat_files/mock/` subdirectories to prevent accidental cleanup of production environment files during startup.

During read operations, `multipart` verifies the remaining quota for single files and the current key; uploads using the same key are counted sequentially. Larger temporary files are handled by temporary files. During persistence, a blob named with an ID issued by the service is written first, followed by an update to the index. Expired and orphaned blobs are handled during startup, during the 10-minute throttling cleanup triggered by authorization requests, and during administrator cleanup. Activity logs only capture the file ID, size, the first 12 digits of the hash, and the protocol.

## Tools and Operational Boundaries

The three protocols share validation and internal correction tools, reusing the Muse side branch within the lock. `jsonschema` was introduced by `mcp`; schema references are restricted to the current definition. Parameter validation only passes the rule name and call number to the correction prompt; the client receives the complete, validated parameters before receiving the shards.

`tool_choice` Since this is simply a request sent based on a prompt, and there is no mandatory interface enforced by the upstream system, the scenario where “a call is requested but only text is returned” must be handled on the server side. `required` When a specific name is specified, if no call is made, resend the follow-up question once; if there is still no call, return `tool_call_required`, rather than treating the opening line as the round’s result. `auto` A response with a clear text answer should end the turn as usual, but if the reply consists only of short, scripted phrases like “Let me check first…” or “Checking for note.txt…,” and there is still no invocation after a follow-up question, report `tool_call_required`—treating scripted text as the turn result is precisely the cause of the client’s silent failure described in issue #6. Consecutive repetitions of the same tool with the same parameters are limited in two ways: the tool results include a `[circuit breaker]` prompt, and when the number of consecutive occurrences in the history reaches `API_TOOL_REPEAT_LIMIT`, the system refuses to send the request and returns `tool_loop_detected`. Both limits are enabled by default and can be adjusted via `/api/settings`. Combined with parameter corrections, the upper limit for the number of upstream sends per request is `1 + API_TOOL_REPAIR_RETRIES + 1`.

Upload metering, the 60-second sliding window based on the key, the number of rounds in global execution, and the entry lock are all managed by the same service process. Requests waiting for the entry lock do not yet consume global round quotas. Creating side branches and reading before sending may involve backoff and retries; post-send timeouts and uncertain results are handled by the client in conjunction with the state from the previous round. For streaming side branch rounds that may still be reconstructed, the response header waits until the actual thread is determined to avoid sending an old ID to the client.

## Comparison of Public Projects

| Projects and Licenses | Interface Adoption and Discard Strategies |
| --- | --- |
| New API, [README / AGPL-3.0 (including Section 7 Addenda)](https://github.com/QuantumNous/new-api/blob/main/README.md), [Relay Interface](https://github.com/QuantumNous/new-api-docs/blob/main/docs/en/api/index.md) | It adopts a shared request model and a layered approach to outputting events based on client protocols, making it convenient for each SDK to consume its own tool call format. It retains the current configuration of a single Muse upstream and a single service process, without introducing multi-vendor routing or cross-node execution states. |
| LiteLLM, [Community Edition MIT, Enterprise Edition requires a separate license](https://github.com/BerriAI/litellm/blob/main/LICENSE), [Endpoint Documentation](https://docs.litellm.ai/docs/supported_endpoints), [Error Reference](https://github.com/BerriAI/litellm-docs/blob/main/docs/proxy/error_reference.md) | Adopts an approach using a separate `Files` resource and an interface that returns stable error categories according to the protocol. File IDs are managed locally by Muse Connect, and session IDs are bound to Muse conversations; the provider’s native file passthrough, cross-provider fallback, and automatic retries after sending are omitted. |

Based solely on the publicly available README and the interface documentation, this implementation was developed independently in accordance with the project agreement; no code was copied. Practices such as redirecting certain web pages to use the fingerprint employed by the API project, or TLS mimicking, IP rotating, and circumventing upstream audits, are all outside the scope of this project.


## Owner and support

Muse Connect is maintained by Wahyu Andika Putra through Andika Putra Dev. Official identity and contact: [andikadev.com](https://andikadev.com), WhatsApp [+62 877-3013-9582](https://wa.me/6287730139582), email [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com), GitHub [github.com/andikaputradev](https://github.com/andikaputradev). Location: Wonosobo and Semarang, Central Java, Indonesia. Any legacy repository or image link still present in update configuration serves only as the release and update path, not as the current owner or support identity.
