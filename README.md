# node-red-contrib-famulor

<img src="nodes/icons/famulor.png" width="40" alt="Famulor" align="right">

[Node-RED](https://nodered.org) nodes for [Famulor](https://www.famulor.io) – AgentOS: One AI agent. Every channel.
Famulor builds AI native business agents for customer communication; voice is one channel of several.
These nodes connect your flows to the voice side of your Famulor agents.
List your assistants, campaigns and calls, read call details (summary, analysis, transcript),
start outbound calls and add leads to campaigns via the
[Famulor public API v1](https://docs.famulor.io).

Get your workspace and API key at **[app.famulor.io](https://app.famulor.io)**.

## Run the read-only example first

[Install the package](#installation), configure your workspace API key, then import the first flow from [Example flows](#example-flows). It lists assistants, campaigns and recent calls without placing a call. Confirm the connection works before using a flow with outbound actions.

## Nodes

| Node | Kind | API |
| --- | --- | --- |
| **famulor-config** | Config: API key (stored as Node-RED credential), base URL, timeout | – |
| **assistants** (`famulor-assistants`) | Read: list assistants | `GET /assistants` |
| **campaigns** (`famulor-campaigns`) | Read: list campaigns, optional status filter | `GET /campaigns` |
| **calls** (`famulor-calls`) | Read: list calls (filters) or get one call by ID | `GET /calls`, `GET /calls/{id}` |
| **outbound call** (`famulor-outbound-call`) | **Action – places a REAL phone call** | `POST /calls` |
| **add lead** (`famulor-add-lead`) | Action: add one lead or a bulk list (≤ 1000) to a campaign | `POST /campaigns/{id}/leads` |

The `call.completed` webhook is received with Node-RED's built-in **http in** node,
see the example flow below.

## Requirements

- Node.js ≥ 18
- Node-RED ≥ 3.0
- A Famulor workspace with **API Access** (plan or add-on). Without it the API answers `403 api_access_required`.

## Installation

From the Node-RED editor: **Menu → Manage palette → Install** and search for `node-red-contrib-famulor`.

Or on the command line in your Node-RED user directory (usually `~/.node-red`):

```bash
npm install node-red-contrib-famulor
```

Restart Node-RED afterwards.

## Configuration

1. In Famulor ([app.famulor.io](https://app.famulor.io)) open **Settings → API Keys** and create a key (starts with `fam_`).
   Keys can be restricted to scopes, e.g. `assistants:read`, `calls:write`, `campaigns:write`, `leads:write`.
2. Drag any Famulor node into a flow, open it and add a new **Famulor** config node.
3. Paste the API key. It is stored encrypted in Node-RED's credentials file and sent as
   `Authorization: Bearer <key>`; it is never written to the flow file or to messages.
4. Keep the base URL `https://app.famulor.io/api/v1`, or use `https://<your-domain>/api/v1` for a white-label tenant.

## Usage

All nodes write the API result to `msg.payload` and response meta (e.g. `pagination.total`) to `msg.famulor.meta`.
Errors are raised so a **catch** node can handle them; `msg.statusCode` carries the HTTP status when available.
API keys are scrubbed from every error message.

### Read nodes

| Input | Used by | Meaning |
| --- | --- | --- |
| `msg.limit`, `msg.offset` | all list nodes | Paging (limit 1–200, default 50) |
| `msg.status` | campaigns, calls | Campaigns: `draft`, `running`, `paused`, `completed`, `archived`. Calls: `queued`, `ringing`, `in_progress`, `completed`, `failed`, `no_answer`, `busy` |
| `msg.direction` | calls | `inbound`, `outbound`, `web` |
| `msg.assistant_id`, `msg.campaign_id` | calls | UUID filters |
| `msg.operation` | calls | `list` or `get` |
| `msg.call_id`, `msg.payload.id` or a string `msg.payload` | calls (`get`) | Call UUID |

Message properties override the values set in the node.

### Outbound call (real calls!)

Every message that reaches **outbound call** dials a real phone number and consumes Famulor credits.
The node stays inactive (status *not armed*) until you tick
**"I understand this node places real phone calls"** in its settings.

```json
{
  "assistant_id": "a1b2c3d4-0000-4000-8000-000000000001",
  "to_number": "+4915123456789",
  "variables": { "customer_name": "Max" },
  "lead": { "name": "Max Mustermann", "company": "Acme" },
  "phone_number_id": "optional caller ID (UUID)"
}
```

Send this as `msg.payload` (or set assistant/number in the node). Numbers are normalised to E.164
(`0049…` → `+49…`). Variable keys must be lowercase (`a-z`, `0-9`, `_`, max 64) and values text (≤ 2000 chars),
numbers or booleans. The output is the created call with status `queued`; read the result later with the
**calls** node (`get`) or via the `call.completed` webhook.

### Add lead

`msg.payload` can be one lead, a phone number string, or an array of up to 1000 leads:

```json
{ "phone": "+4915123456789", "name": "Jane Doe", "email": "jane.doe@example.com", "custom_fields": { "company": "Acme Corp" } }
```

The campaign comes from the node setting, `msg.campaign_id` or `msg.payload.campaign_id`.
If the campaign is running, new leads may be called automatically.

## Example flows

Import them via **Menu → Import → Examples → node-red-contrib-famulor**, or from the [`examples/`](examples) folder:

- `01-read-assistants-campaigns-calls.json` – list assistants, running campaigns and recent calls, then read the first call's details.
- `02-outbound-call.json` – start an outbound call (node ships **not armed**).
- `03-add-lead-to-campaign.json` – add a lead to a campaign.
- `04-call-completed-webhook.json` – receive the assistant's `call.completed` webhook with **http in** at
  `POST /famulor/call-completed`. Enter `https://<your-node-red>/famulor/call-completed` in Famulor under
  **Assistant → Settings → Automations → Call completed → Webhook** and use *Send test*. This per-assistant URL is
  unsigned, so protect the endpoint (secret path, reverse-proxy auth). Payload fields (the call `id` is a string/UUID in API v1, do not treat it as a number):
  [docs.famulor.io/api-v1/webhooks/post-call](https://docs.famulor.io/api-v1/webhooks/post-call).

## Development

```bash
npm install
npm test                                     # unit tests (HTTP mocked with nock)
FAMULOR_TEST_API_KEY=fam_... npm run test:live   # optional, READ-ONLY live checks
```

The live suite only lists assistants, campaigns and calls and reads one call; any non-GET request is blocked.

## Links

- Famulor app: [app.famulor.io](https://app.famulor.io)
- Website: [famulor.io](https://www.famulor.io)
- API docs: [docs.famulor.io](https://docs.famulor.io)
- More from Famulor: [Famulor-Skill](https://github.com/Famulor-SI/Famulor-Skill), [Famulor-MCP](https://github.com/Famulor-SI/Famulor-MCP), [famulor-python](https://github.com/Famulor-SI/famulor-python) (`pip install famulor`)
- Issues: [Famulor-SI/node-red-contrib-famulor](https://github.com/Famulor-SI/node-red-contrib-famulor/issues)

## License

MIT
