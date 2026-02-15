# taunahi-api

Unofficial TypeScript client for the [Taunahi](https://www.taunahi.net) remote control WebSocket API.

> **Note:** Authentication (obtaining a valid `SESSION` cookie) is **not** handled by this library. You must provide one from an authenticated browser session.

## Install

```bash
npm install
npm run build
```

## Quick Start

```ts
import { TaunahiClient } from "taunahi-api";

const client = new TaunahiClient({
  sessionCookie: "your-SESSION-cookie-value",
});

// 1. Create an API key for a player UUID
const { apiDomain, apiKey } = await client.createKey("c7683abe-f7f7-4db3-bf95-e1da039562a7");

// 2. Connect the WebSocket (auto-starts heartbeats every 30s)
client.connect();

// 3. Listen for events
client.on("connected", () => console.log("Connected!"));
client.on("image", (url, time) => console.log("Screenshot:", url));
client.on("message", (msg) => console.log("Message:", msg));
client.on("disconnected", (code, reason) => console.log("Disconnected:", code));

// 4. Take a screenshot (returns a promise)
const { url, time } = await client.screenshot();
console.log(url);

// 5. Send any custom command
client.send({ action: "screenshot" });

// 6. Disconnect when done
client.disconnect();
```

## API

### `new TaunahiClient(options)`

| Option | Type | Required | Description |
|--------|------|----------|-------------|
| `sessionCookie` | `string` | Yes | `SESSION` cookie from an authenticated taunahi.net browser session |
| `baseUrl` | `string` | No | Override the base URL (default: `https://www.taunahi.net`) |

### Methods

| Method | Description |
|--------|-------------|
| `createKey(uuid)` | POST to `/api/v1/remotecontrol/createkey` – returns `{ success, apiDomain, apiKey }` |
| `connect(opts?)` | Open WebSocket. Uses stored key from `createKey()`, or pass `{ apiDomain, apiKey }` |
| `connectTo(uuid)` | Shorthand: `createKey()` then `connect()` |
| `disconnect()` | Close the WebSocket and stop heartbeats |
| `send(command)` | Send a JSON command, e.g. `{ action: "screenshot" }` |
| `screenshot(timeout?)` | Send screenshot command and await the image response |
| `connected` | `boolean` getter – whether the WebSocket is open |

### Events

| Event | Payload | Description |
|-------|---------|-------------|
| `connected` | – | WebSocket opened, heartbeats started |
| `disconnected` | `(code, reason)` | WebSocket closed |
| `image` | `(url, time)` | Screenshot image received |
| `message` | `(msg)` | Any parsed WebSocket message |
| `error` | `(err)` | WebSocket error |
| `heartbeat` | – | Heartbeat sent |

## Run the Example

Rename .env.example and fill it out

### Run example file

```bash
npm run example
```

## License

ISC
