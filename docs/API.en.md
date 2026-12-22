# Connect Muse Connect to the LLM client

[Bahasa Indonesia](API.md) | [English](API.en.md)

First, log in to Muse under "Account Management" in the console. By default, `/v1` uses a service account. The toggle in the upper-right corner of the console applies only to the current tab.

Set a `API_KEYS` key for the client. Multiple keys can be separated by commas, spaces, or line breaks; `ADMIN_TOKEN` can also be used to call `/v1`. If neither is configured, only access from the local loopback address is allowed. Use HTTPS for remote access.

The following example uses `http://127.0.0.1:8080`; `MUSE_API_KEY` is the key environment variable you set on your client terminal.

## Select an Account by Key

In "Account Management → Account Assignment," select an account for API Key. The number corresponds to the configuration position for `API_KEYS`; duplicate keys are displayed in the order they first appear. After saving, the key is bound to the account, and reordering preserves the binding. Removing a key will unbind it. Requests using `ADMIN_TOKEN`, keys without a specified account, and local access without a key all follow the service account.

After authorization, chats, sessions, and file requests are routed based on the key; the `X-Muse-Account` value sent by the client does not affect this selection. After re-binding, the sessions and files associated with the original account remain under that account; if you wish to continue using them, you can reassign the original key to the original account. If the login expires, update the login for the corresponding account from the console.

The administrator can use `GET /api/account-routing` to read the current assignment, then submit changes to `PUT /api/account-routing`. Keep the read result at `revision`; use the returned temporary key at `keys[].id`; and use the target account ID from `GET /api/accounts`. Example:

```json
{
  "revision": "<revision>",
  "service": "<account ID>",
  "channels": { "telegram": "default" },
  "keys": { "<keys[].id>": null }
}
```

`default` refers to the initial account; `null` revokes the independent assignment of that channel or secret; omitted fields retain their original values. If the assignment or secret has changed, the service returns a 409 error; re-read the data and resubmit. Secret entries return only the configuration location, temporary ID, and bound account ID.

## Claude Code

Set `ANTHROPIC_BASE_URL` to the service address, omitting `/v1` at the end. Background mini-model requests use a temporary side branch.

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080
export ANTHROPIC_AUTH_TOKEN="$MUSE_API_KEY"
export ANTHROPIC_MODEL=muse-side
export ANTHROPIC_DEFAULT_HAIKU_MODEL=muse-ephemeral
claude
```

In PowerShell, use notations such as `$env:ANTHROPIC_BASE_URL = 'http://127.0.0.1:8080'` to configure variables with the same name. You can also use `ANTHROPIC_API_KEY` to send `x-api-key`. For more configuration options, see the [Claude Code Gateway Access Guide](https://code.claude.com/docs/en/llm-gateway-connect).

## OpenAI SDK and Cherry Studio

OpenAI The client's Base URL is `http://127.0.0.1:8080/v1`; select model `muse-side`.

```python
import os
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key=os.environ["MUSE_API_KEY"])
reply = client.chat.completions.create(
    model="muse-side",
    messages=[{"role": "user", "content": "Explain what you can do in three sentences."}],
)
print(reply.choices[0].message.content)
```

Use `curl` to view a round of streaming replies (`-N` to flush the `curl` output buffer):

```bash
curl -fsSN http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"muse-side","stream":true,"messages":[{"role":"user","content":"Hello"}]}'
```

## Codex CLI (Responses Basic Compatibility)

Select a custom provider in the [Codex Profile](https://learn.chatgpt.com/docs/config-file/config-reference):

```toml
model_provider = "muse-connect"
model = "muse-side"

[model_providers.muse-connect]
name = "Muse Connect"
base_url = "http://127.0.0.1:8080/v1"
env_key = "MUSE_API_KEY"
wire_api = "responses"
```

Responses Supports text, function calls, and function results. If `conversation_id` is not provided, the full `input` history is sent in each round; the service ignores `previous_response_id`. Tools are executed by the client; Responses only processes `function` tools. Regular text requests for OpenAI and Anthropic may also use inline Base64 images; remote images URL are marked as skipped in the input. Token usage is an estimate.

## Selecting a Conversation Mode

| Model | Write Location |
| --- | --- |
| `muse-side` | Side branch. When the history is continuous, only new content is sent. If no logical ID is passed, edits or rollbacks will be reapplied to the new side branch. |
| `muse-main` | Muse main chat; shares chat history with the web version. |
| `muse-ephemeral` | A temporary branch is created each time and is reclaimed once processing is complete. |
| `muse` | `API_DEFAULT_MODE`, default `side`. Other model names also use this; model names containing `haiku` use a temporary branch. |

Model names in dialogue requests are not subject to whitelist validation: incorrectly spelled names are treated as `API_DEFAULT_MODE`, and the response echoes the original name sent by the client; they appear as “Custom Model” in the console activity log. To verify whether a name is supported, use `GET /v1/models/{id}`.

`X-Muse-Mode: side|main|ephemeral` A pattern that can override the model. `X-Muse-Session` Create a mapping using an existing Muse branch; this takes precedence over the pattern selection; retain this branch when cleaning up the mapping.

## Resume the conversation with the same ID

In the first round, you can omit `conversation_id` or assign an ID to each conversation. Once an ID is included, requests under the same secret key will reuse the Muse conversation; you can still continue by switching model aliases or adjusting system prompts. Only new entries in the matched history are sent; a streamlined client can send only the latest messages. If the history provided in the request cannot be matched with the previous round, the service will send the provided history within the original conversation, and messages already present in Muse will be retained.

```json
{
  "model": "muse-side",
  "conversation_id": "release-notes:2026-12",
  "messages": [{"role": "user", "content": "Continue organizing the release steps mentioned earlier."}]
}
```

Chat Completions, Responses, and Messages all support top-level fields; Anthropic also accepts `metadata.conversation_id`. Requests are selected in the following order: top-level fields, Anthropic metadata, and `X-Muse-Conversation` request headers. ID length is 1–128, with a character range of `[A-Za-z0-9_.:@-]`; Server-issued IDs are `conv_<32 hex digits>`. Regular model aliases retain the bound schema; switching to another schema using `X-Muse-Mode` or an explicit schema model returns `conversation_mode_conflict`. An explicit ID combined with `ephemeral` creates a persistent branch. Temporary branches with omitted IDs are recycled as usual; subsequently returning the ID for that round will start from a new branch.

Successful responses—both JSON and `X-Muse-Conversation`—include an ID in their response headers. Streaming requests are derived from response headers or termination frames: the Chat end block (and optional usage block), `response.completed.response` in Responses, and `message_stop` in Anthropic. `X-Muse-Session-Id` is the current Muse branch ID (empty for the main conversation), and `X-Muse-Mode` is the actual mode.

If a Muse branch in the mapping has been deleted, the service will rebuild it at most once, retaining the logical ID, and forward the system prompts, tools, and history provided in the request to the new branch. `X-Muse-Rebuilt: 1` indicates that the existing branch was replaced in this round. When the lightweight client sends only the latest round, `X-Muse-Context-Lost: 1` indicates that earlier history was not restored during the rebuild. To ensure a complete restoration, the client should retain and submit the complete conversation history.

### Creating, Viewing, and Deleting Sessions

```bash
curl -fsS http://127.0.0.1:8080/v1/conversations \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"conversation_id":"release-notes:2026-12","mode":"side","title":"Release steps"}'
```

```json
{
  "id": "release-notes:2026-12",
  "object": "conversation",
  "mode": "side",
  "session_id": "muse-side-id",
  "created_at": 1796860800,
  "last_used_at": 1796860800,
  "expires_at": 1797120000,
  "turns": 0
}
```

| Request | Response |
| --- | --- |
| `POST /v1/conversations` | Create a session. `conversation_id`, `mode`, and `title` can all be omitted. Resubmitting a valid session with the same name will return the original session. |
| `GET /v1/conversations` | `{"object":"list","data":[…],"has_more":false}`, lists only sessions for which the current key is valid. |
| `GET /v1/conversations/{id}` | The conversation partner from the previous example. |
| `DELETE /v1/conversations/{id}` | `{"id":"release-notes:2026-12","object":"conversation","deleted":true}`. At the same time, delete the Muse branch created by API and still managed by it. |

Session duration is measured in Unix seconds; `expires_at: null` indicates a reserved mapping. After the idle time expires, using the same logical ID will initiate a new session. After disabling `API_CONVERSATIONS_ENABLED`, the management interface and explicit JSON IDs will return a 404 error, but the original fingerprint matches and request header hints will remain valid.

## Use `file_id` to quote long text after uploading

Save long prompts or tool lists as files to avoid taking up JSON escape space and command-line length, and to facilitate reuse across multiple requests. When using `curl -F 'file=@notes.md'`, the command line contains only the path, and the file body remains in the request body. Muse ultimately receives the expanded text and enforces the same upstream risk control rules. Compatibility layer logs and activity records are not written to the body or the client filename.

```bash
curl -fsS http://127.0.0.1:8080/v1/files \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -F 'file=@notes.md' -F 'purpose=user_data'
```

```json
{
  "id": "file-0123456789abcdef01234567",
  "object": "file",
  "bytes": 1260,
  "created_at": 1796860800,
  "expires_at": 1796947200,
  "filename": "notes.md",
  "purpose": "user_data",
  "status": "processed"
}
```

Accept UTF-8 for `.txt`, `.md`, and `.json`; if there is no extension, use `text/plain`, `text/markdown`, and `application/json` to indicate the type. The service removes the leading UTF-8 BOM, rejects NUL, and parses the JSON file. `bytes` and quotas are counted in uploaded bytes and include BOM. `purpose` has a maximum length of 64 characters; the default is `user_data`. The expiration time is determined at upload; references are not renewed.

| Request | Response |
| --- | --- |
| `GET /v1/files` | `{"object":"list","data":[…],"has_more":false}`, lists only files for which the current key is valid. |
| `GET /v1/files/{id}` | The file object from the previous example. |
| `GET /v1/files/{id}/content` | UTF–8 text, `Content-Type: text/plain; charset=utf-8`. |
| `DELETE /v1/files/{id}` | `{"id":"file-0123456789abcdef01234567","object":"file","deleted":true}`。 |

You can place the file in the message's `content` array and select a content block according to the protocol:

- Chat Completions：`{"type":"file","file":{"file_id":"file-0123456789abcdef01234567"}}`
- Responses：`{"type":"input_file","file_id":"file-0123456789abcdef01234567"}`
- Anthropic Messages：`{"type":"document","source":{"type":"file","file_id":"file-0123456789abcdef01234567"}}`

You can also use `muse_files`, which is shared by all three interfaces, to place different files in their corresponding locations. All fields can be omitted:

```json
{
  "model": "muse-side",
  "messages": [{"role": "user", "content": "Write a release summary from this data."}],
  "muse_files": {
    "system_prompt": "file-00112233445566778899aabb",
    "user_prompt": "file-112233445566778899aabbcc",
    "context": ["file-0123456789abcdef01234567"],
    "tools": "file-2233445566778899aabbccdd"
  }
}
```

`system_prompt` is appended to the beginning of the system prompt; `user_prompt` becomes the end-user message and is appended if an end-user message already exists; `context` is inserted before the final message. Text files are delimited by `[File: filename]` and `[/File]`. `tools` is a JSON file containing an array of definitions for the current protocol tools; it is merged with the tool specified in the request itself, and a tool with the same name returns a 400 status code.

### Upload in a Single Request

The three generation endpoints also accept `multipart/form-data`. `request` is a standard JSON request string and can be omitted; if omitted, the default model is `muse`—for example, only `user_prompt` is provided. `context` can be repeated; each of the remaining file fields should be provided once:

```bash
curl -fsS -i http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -F 'request={"model":"muse-side","messages":[{"role":"user","content":"Generate a release summary"}]}' \
  -F 'system_prompt=@style.txt' \
  -F 'context=@notes.md' -F 'context=@changes.txt' \
  -F 'user_prompt=@question.txt' -F 'tools=@chat-tools.json' \
  -F 'store=true'
```

By default, temporary files are released after this round of parsing, and the response does not return a file ID. When using `store=true`, `X-Muse-File-Ids` returns comma-separated IDs in the order they were uploaded via the form, which can be referenced later. Both temporary and persistent uploads are included in the size check for this request, and the quota is verified together with the disk space already occupied by this key. The maximum size for JSON in a request or `request` in a multipart request is 20 MiB; all files, when expanded, remain subject to the limit specified in `API_MAX_PROMPT_CHARS`. If the size exceeds this limit, please split the files or shorten the input.

## The tool is executed by the client

Use `tool_choice` to select the strategy for this round: `auto` allows tools or text; `none` disables tools; `required` (Anthropic is equivalent to `any`) prompts Muse to call a tool; when a name is specified, only that tool is resolved. Chat and Responses return at most one invocation when `parallel_tool_calls: false` is set; Anthropic sets `disable_parallel_tool_use: true` in `tool_choice`. Parallel processing is allowed by default.

Muse returns the call as plain text, and the service then translates it into the tool fields for each protocol. The original text looks like this:

```text
<muse_tool name="weather">{"city":"Tokyo"}</muse_tool>
```

Tags must be on separate lines and placed outside the Markdown code block; the JSON within the tag must conform to the tool’s parameter schema; text outside the tag serves as the body of the same round.

Both `required` and the specified name are simply requests sent to Muse along with the prompt; they are not mandatory constraints at the API level: Muse may still respond with just a plan or an opening line without generating any calls. The service will first append a follow-up prompt asking “Call the tool directly now” (`API_TOOL_NUDGE`, enabled by default): Under `required` or a specified name, if no call is made after the follow-up, a 502 error is returned `tool_call_required`; under `auto`, if the response is merely “Let me check first…” or “Checking for note.txt…”—a brief, preparatory phrase—it will also return a 502 error `tool_call_required` if no call is made after the follow-up; explicit text answers are returned as usual via `finish_reason: "stop"`. Therefore, when follow-up queries and circuit breakers are enabled, a single request can send up to `1 + API_TOOL_REPAIR_RETRIES + 1` calls to Muse (default is 3).

Chat Completions Examples:

```json
{
  "model": "muse-side",
  "messages": [{"role":"user","content":"Check the weather in Tokyo."}],
  "tools": [{"type":"function","function":{"name":"weather","parameters":{
    "type":"object","properties":{"city":{"type":"string"}},"required":["city"]
  }}}],
  "tool_choice": {"type":"function","function":{"name":"weather"}},
  "parallel_tool_calls": false
}
```

Responses In `tools`, place `name` and `parameters` on the same layer as `type: "function"`, and specify `{"type":"function","name":"weather"}` as the tool. Anthropic Use `{"name":"weather","input_schema":{…}}`, and specify `{"type":"tool","name":"weather","disable_parallel_tool_use":true}` as the tool.

When a call is received, execute the local tool using its call ID and return the results: Chat returns `role: "tool"` and `tool_call_id`, Responses returns `function_call_output` and `call_id`, and Anthropic returns `tool_result` and `tool_use_id`. The streaming client concatenates parameter fragments based on the call location and executes the command only after obtaining the complete JSON. Validation supports Draft 2020-12 (default) and Draft 7; only local references are parsed. Incorrect parameters are first attempted to be corrected internally by Muse; if that fails, `invalid_tool_arguments` is returned. When the tool feature is disabled, regular requests use text mode and receive `X-Muse-Tools: disabled`; requests specifying a required tool return a 400 error.

Continuous repetition of the same tool with the same parameters consumes an entire round of waiting without yielding new information; the service imposes limits on this behavior in two places. When the tool returns results, if this is the second consecutive occurrence of the call, a line of text `[circuit breaker]` will be appended to the end of the result, prompting Muse to change the parameters or directly identify the point of blockage. When a new request is received, if the number of consecutive identical calls in the history has reached `API_TOOL_REPEAT_LIMIT` (default 3), the request will not be sent in this round and a 409 `tool_loop_detected` error will be returned immediately. The client should change the parameters, fix the local tool environment, or create a new session. Setting this value to 0 disables both of these checks. Tool execution failures are caused by environmental issues that the service cannot resolve on the client’s behalf; providing actionable error messages (e.g., what is missing, how to install it) is more effective than having the model retry the request as-is.

## Handling Errors

OpenAI The interface returns `type`, `code`, `message`, and `muse_action`; field errors may also carry `param`. Anthropic reserves `{"type":"error","error":{…}}` and adds `muse_action` to the internal error object. Errors that have begun streaming are terminated by a protocol-native SSE error event.

```json
{
  "error": {
    "type": "rate_limit_error",
    "code": "server_busy",
    "message": "API concurrency capacity is full. Try again later.",
    "muse_action": "retry"
  }
}
```

| Condition | HTTP | OpenAI `type` / `code` | `muse_action` |
| --- | ---: | --- | --- |
| Current key has reached the 60-second request limit | 429 | `rate_limit_error` / `rate_limit_exceeded` | `retry` |
| The number of rounds currently in progress API has reached the global limit | 429 | `rate_limit_error` / `server_busy` | `retry` |
| The previous round of the same session was not completed; waiting for timeout | 409 | `invalid_request_error` / `conversation_busy` | `retry` |
| Muse Bandwidth Limiting | 429 | `rate_limit_error` / `muse_rate_limited` | `retry` |
| Muse gateway failure, service temporarily unavailable, response timeout | 502 / 503 / 504 | `api_error` / `muse_gateway_error`, `muse_unavailable`, `muse_timeout` | `retry` |
| Muse session has expired, and it was not restored during this rebuild | 502 | `api_error` / `muse_session_not_found` | `new_session` |
| Muse Cookie Inactive or not configured; please update in the console | 401 | `authentication_error` / `muse_auth_error` | `manual` |
| Outbound proxy restricted, upstream configuration incompatible | 502 | `api_error` / `muse_proxy_error`, `muse_configuration_error` | `manual` |
| Invalid tool definition, required tool disabled, session mode conflict | 400 | `invalid_request_error` / `invalid_tool_schema`, `tools_not_supported`, `conversation_mode_conflict` | `manual` |
| Tool parameter update failed | 502 | `api_error` / `invalid_tool_arguments` | `retry` |
| After one follow-up question, the response is still limited to the plan, with no invocation (`required`, specified tool, or a short, plan-based phrase under `auto`) | 502 | `api_error` / `tool_call_required` | `retry` |
| Consecutive repetitions of the same tool call have reached the limit | 409 | `invalid_request_error` / `tool_loop_detected` | `manual` |
| File type, non-compliant encoding, or JSON | 400 | `invalid_request_error` / `unsupported_file_type`, `invalid_file_encoding`, `invalid_json_file` | `manual` |
| File is too large or exceeds the quota | 413 | `invalid_request_error` / `file_too_large`, `file_quota_exceeded` | `manual` |
| File or session not found; feature disabled | 404 | `invalid_request_error` / `file_not_found`, `conversation_not_found`, `api_files_disabled`, `api_conversations_disabled` | `manual` |
| Compatibility Interface Completely Disabled | 404 | `not_found_error` / `api_disabled` | `manual` |
| `GET /v1/models/{id}` Model not found | 404 | `not_found_error` / `model_not_found` | `manual` |
| Dialog request references an expired file | 400 | `invalid_request_error` / `file_expired` | `manual` |
| The latest user message itself exceeds the prompt length limit (distinct from error code 413, which indicates a file size limit exceeded) | 400 | `invalid_request_error` / None | `manual` |

HTTP 429 with `Retry-After` in seconds. The service only performs jittered backoff retries for transient failures that occur before transmission (e.g., failure to create a branch or read the conversation list). When the transmission result is uncertain, the client should first confirm whether the previous round has reached Muse before deciding whether to retransmit. When encountering `new_session`, the client may use a different ID and include the history required for recovery.

Regular streaming requests can begin streaming before the response is complete, with keepalive messages sent every 8 seconds. If tool parameter validation must be completed first or if it is necessary to determine whether to rebuild a branch, send the HTTP header once the service results are confirmed, and then output the data in segments according to the protocol.

## Administration and Operation Settings

The model list and details are `GET /v1/models`, `GET /v1/models/{id}`; Anthropic estimates the number of input tokens using `POST /v1/messages/count_tokens`.

The administrator uses `ADMIN_TOKEN` to access `GET /api/compat/status` and view the total number of sessions, files, and bytes, as well as the global rate-limiting/concurrency rejection count `rate_limited_total` and the number of retries before sending `retried_total`. Use `DELETE /api/compat/sessions/{conversation_key}` to delete mappings; the values are taken from the status list. `POST /api/compat/cleanup` returns `{"ok":true,"removed":2,"files_removed":1}`; by default, it reclaims idle mappings, legacy temporary branches older than ten minutes, expired files, and orphaned files. Passing `{"all":true}` also cleans up unoccupied persistent mappings, while retaining the Muse main conversation and explicitly specified branches.

The "API Access" option in the console allows you to view and clear sessions for the account currently selected in the tab. When the script calls the `/api/compat/*` management interface mentioned above, use `X-Muse-Account: <account ID>` to specify an account; if omitted, the initial account is used.

Edit the environment variables listed in [`.env.example`](../.env.example), or use hot reload in section `api` of `/api/settings`. The original `enabled`, `keys`, `default_mode`, `tools_enabled`, `max_prompt_chars`, and `side_idle_hours` also support hot updates. When prompts are excessively long, prioritize retaining the most recent user message; if the most recent message alone exceeds the limit, it must be split.

| Environment Variable | `settings.api` Key | Default Value / Range | Adjustment Recommendations |
| --- | --- | --- | --- |
| `API_ENABLED` | `enabled` | `true` | After closing, `/v1` all return a 404 `api_disabled`. |
| `API_TOOLS_ENABLED` | `tools_enabled` | `true` | After closing, normal requests are downgraded to text mode and marked with `X-Muse-Tools: disabled`. |
| `API_MAX_PROMPT_CHARS` | `max_prompt_chars` | 200,000; 4,000–2,000,000 characters | Maximum length of the expanded prompt, including both file and tool definitions. |
| `API_SIDE_IDLE_HOURS` | `side_idle_hours` | 72; 0–8,760 hours | 0 indicates that the mapping never expires. |
| `API_FILES_ENABLED` | `files_enabled` | `true` | Can be turned off when there are only JSON text entries. |
| `API_FILE_MAX_BYTES` | `file_max_bytes` | 2,097,152; 1,024–33,554,432 bytes | Set to a common single-file size. |
| `API_FILE_TOTAL_BYTES` | `file_total_bytes` | 20,971,520; 1,024–5,368,709,12 bytes/key | Reserve space for shared context and tool files. |
| `API_FILE_TTL_HOURS` | `file_ttl_hours` | 24; 1–720 hours | Affects only newly uploaded files; short tasks may shorten the retention period. |
| `API_CONVERSATIONS_ENABLED` | `conversations_enabled` | `true` | Continue using the original fingerprint match after closing. |
| `API_LOCK_TIMEOUT_SEC` | `lock_timeout_sec` | 120; 1–900 seconds | Increase appropriately for single sessions that typically involve long replies. |
| `API_TOOL_VALIDATION` | `tool_validation` | `true` | Keep enabled; the client will only receive calls that pass validation. |
| `API_TOOL_REPAIR_RETRIES` | `tool_repair_retries` | 1; 0–3 times | If set to 0, the check fails and an error is returned immediately, reducing additional wait time. |
| `API_TOOL_NUDGE` | `tool_nudge` | `true` | If there are no calls under the required tools, ask for clarification once; if closed, return directly to `tool_call_required`. |
| `API_TOOL_REPEAT_LIMIT` | `tool_repeat_limit` | 3; 0–20 times | The same rejection threshold is repeated consecutively for each call; 0 turns off prompts and rejections. |
| `API_RATE_LIMIT_PER_MIN` | `rate_limit_per_min` | 0; 0–6,000 times per minute per key | 0 means off; the shared entry is set to the normal request frequency. |
| `API_MAX_CONCURRENCY` | `max_concurrency` | 8; Rounds 1–64 | Reduce concurrency first when upstream response is slow. |
| `API_RETRY_MAX` | `retry_max` | 2; 0–5 times | Set to 0 to disable automatic retries, making it easier to diagnose failures directly. |

The session idle time uses `API_SIDE_IDLE_HOURS` (72 hours; 0 indicates never expires); the file expiration time is calculated separately.


## Owner and support

Muse Connect is maintained by Wahyu Andika Putra through Andika Putra Dev. Official identity and contact: [andikadev.com](https://andikadev.com), WhatsApp [+62 877-3013-9582](https://wa.me/6287730139582), email [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com), GitHub [github.com/andikaputradev](https://github.com/andikaputradev). Location: Wonosobo and Semarang, Central Java, Indonesia. Any legacy repository or image link still present in update configuration serves only as the release and update path, not as the current owner or support identity.
