import { EventEmitter } from "events";
import WebSocket from "ws";
import type {
  TaunahiClientOptions,
  CreateKeyResponse,
  WebSocketCommand,
  WebSocketMessage,
  ImageMessage,
  ScriptSelectionMessage,
  ScriptInfo,
  TaunahiEvents,
} from "./types.js";

const DEFAULT_BASE_URL = "https://www.taunahi.net";
const HEARTBEAT_INTERVAL_MS = 30_000;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:147.0) Gecko/20100101 Firefox/147.0";

export class TaunahiClient extends EventEmitter {
  private readonly cookies: string;
  private readonly baseUrl: string;
  private readonly verbose: boolean;

  private ws: WebSocket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private apiDomain: string | null = null;
  private apiKey: string | null = null;
  private lastCommandTime: number = 0;
  private readonly commandDelayMs: number = 3000;

  constructor(options: TaunahiClientOptions) {
    super();
    this.cookies = options.cookies;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.verbose = options.verbose ?? false;
  }

  // Event helpers with typed events

  override on<K extends keyof TaunahiEvents>(event: K, listener: TaunahiEvents[K]): this {
    return super.on(event, listener);
  }

  override once<K extends keyof TaunahiEvents>(event: K, listener: TaunahiEvents[K]): this {
    return super.once(event, listener);
  }

  override emit<K extends keyof TaunahiEvents>(event: K, ...args: Parameters<TaunahiEvents[K]>): boolean {
    return super.emit(event, ...args);
  }

  /**
   * Request a remote-control API key for a given player UUID.
   * Requires a valid SESSION cookie from an authenticated browser session.
   */
  async createKey(uuid: string): Promise<CreateKeyResponse> {
    const url = `${this.baseUrl}/api/v1/remotecontrol/createkey`;
    this.log(`POST ${url} (uuid=${uuid})`);

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        "User-Agent": USER_AGENT,
        Cookie: this.cookies,
        Referer: `${this.baseUrl}/dashboard/control/${uuid}`,
        Origin: this.baseUrl,
      },
      body: JSON.stringify({ uuid }),
    });

    this.log(`Response: ${res.status} ${res.statusText}`);

    if (!res.ok) {
      throw new Error(`createKey failed: ${res.status} ${res.statusText}`);
    }

    const body = (await res.json()) as CreateKeyResponse;
    this.log(`createKey result: domain=${body.apiDomain} key=${body.apiKey} success=${body.success}`);

    if (!body.success) {
      throw new Error("createKey returned success=false");
    }

    this.apiDomain = body.apiDomain;
    this.apiKey = body.apiKey;

    return body;
  }


  /**
   * Open a WebSocket connection.
   *
   * If `createKey()` was called beforehand, the stored domain & key are used.
   * You can also pass them explicitly (e.g. if you already have a key).
   */
  connect(options?: { apiDomain?: string; apiKey?: string }): void {
    const domain = options?.apiDomain ?? this.apiDomain;
    const key = options?.apiKey ?? this.apiKey;

    if (!domain || !key) {
      throw new Error(
        "No apiDomain/apiKey available. Call createKey() first or pass them to connect()."
      );
    }

    const wsUrl = `${domain}/api/remotecontrol/ws?apiKey=${key}`;
    this.log(`Opening WebSocket: ${wsUrl}`);

    this.ws = new WebSocket(wsUrl, {
      headers: {
        "User-Agent": USER_AGENT,
        Origin: this.baseUrl,
        Cookie: this.cookies,
      },
    });

    this.ws.on("open", () => {
      this.log("WebSocket open – starting heartbeat");
      this.startHeartbeat();
      this.emit("connected");
    });

    this.ws.on("message", (raw: WebSocket.RawData) => {
      const text = raw.toString();

      // Ignore heartbeat echoes / acks
      if (text === "heartbeat") {
        this.log("<< heartbeat ack");
        return;
      }

      this.log(`<< ${text.length > 300 ? text.slice(0, 300) + "…" : text}`);

      try {
        const msg = JSON.parse(text) as WebSocketMessage;
        this.emit("message", msg);

        if (msg.type === "image") {
          const img = msg as ImageMessage;
          this.log(`Image received: ${img.data.url}`);
          this.emit("image", img.data.url, img.data.time);
        } else if (msg.type === "scriptSelection") {
          const sel = msg as ScriptSelectionMessage;
          this.log(`Script list received (${sel.data.scripts.length} scripts)`);
          this.emit("scriptSelection", sel.data.scripts);
        }
      } catch {
        this.log("Non-JSON frame received");
        // Non-JSON frame – emit as generic message
        this.emit("message", { type: "raw", data: text });
      }
    });

    this.ws.on("close", (code: number, reason: Buffer) => {
      this.log(`WebSocket closed: ${code} ${reason.toString()}`);
      this.stopHeartbeat();
      this.emit("disconnected", code, reason.toString());
    });

    this.ws.on("error", (err: Error) => {
      this.log(`WebSocket error: ${err.message}`);
      this.emit("error", err);
    });
  }

  /**
   * Convenience: create a key and immediately connect.
   */
  async connectTo(uuid: string): Promise<void> {
    this.log(`connectTo: ${uuid}`);
    await this.createKey(uuid);
    this.connect();
  }

  /** Disconnect the WebSocket gracefully. */
  disconnect(): void {
    this.log("Disconnecting");
    this.stopHeartbeat();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /** Whether the WebSocket is currently open. */
  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  // == Commands ==

  /**
   * Send a raw command object over the WebSocket.
   * Automatically delays 3 seconds between commands to prevent rate limiting.
   *
   * ```ts
   * await client.send({ action: "screenshot" });
   * ```
   */
  async send(command: WebSocketCommand): Promise<void> {
    this.requireConnection();
    
    const now = Date.now();
    const timeSinceLastCommand = now - this.lastCommandTime;
    
    if (timeSinceLastCommand < this.commandDelayMs) {
      const waitTime = this.commandDelayMs - timeSinceLastCommand;
      this.log(`Waiting ${waitTime}ms before sending command...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
    
    const payload = JSON.stringify(command);
    this.log(`>> ${payload}`);
    this.ws!.send(payload);
    this.lastCommandTime = Date.now();
  }

  /**
   * Request a screenshot and wait for the image URL response.
   * Resolves with `{ url, time }`.
   */
  async screenshot(timeoutMs = 10_000): Promise<{ url: string; time: number }> {
    return new Promise(async (resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener("image", onImage);
        reject(new Error("screenshot timed out"));
      }, timeoutMs);

      const onImage = (url: string, time: number) => {
        clearTimeout(timer);
        resolve({ url, time });
      };

      this.once("image", onImage);
      await this.send({ action: "screenshot" });
    });
  }

  /**
   * Execute an in-game command (e.g. "warp galatea", "skyblock").
   * The leading `/` is NOT included.
   */
  async command(command: string): Promise<void> {
    await this.send({ action: "command", data: { command } });
  }

  /** Stop the currently running script. */
  async stopScript(): Promise<void> {
    await this.send({ action: "stopScript" });
  }

  /** Switch to a different lobby. */
  async switchLobby(): Promise<void> {
    await this.send({ action: "switchLobby" });
  }

  /** Tell the mod to disconnect from the server. */
  async disconnectPlayer(): Promise<void> {
    await this.send({ action: "disconnect" });
  }

  /** Tell the mod to reconnect to the server. */
  async reconnectPlayer(): Promise<void> {
    await this.send({ action: "reconnect" });
  }

  /**
   * Request the list of available scripts.
   * Resolves with an array of `ScriptInfo`.
   */
  async getScripts(timeoutMs = 10_000): Promise<ScriptInfo[]> {
    return new Promise(async (resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener("scriptSelection", onSelection);
        reject(new Error("scriptSelection timed out"));
      }, timeoutMs);

      const onSelection = (scripts: ScriptInfo[]) => {
        clearTimeout(timer);
        resolve(scripts);
      };

      this.once("scriptSelection", onSelection);
      await this.send({ action: "scriptSelection" });
    });
  }

  /**
   * Start a script by its farm ID (e.g. "mangrove", "netherwart:0").
   * Use `getScripts()` to discover available IDs.
   */
  async startScript(farmId: string): Promise<void> {
    await this.send({ action: "startScript", data: { farmId } });
  }

  // == Heartbeat ==

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.log(`Starting heartbeat (every ${HEARTBEAT_INTERVAL_MS}ms)`);
    this.heartbeatTimer = setInterval(() => {
      if (this.connected) {
        this.log(">> heartbeat");
        this.ws!.send("heartbeat");
        this.emit("heartbeat");
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      this.log("Stopping heartbeat");
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // == Helpers ==

  private log(msg: string): void {
    if (this.verbose) {
      const ts = new Date().toISOString();
      console.log(`[taunahi ${ts}] ${msg}`);
    }
  }

  private requireConnection(): void {
    if (!this.connected) {
      throw new Error("WebSocket is not connected");
    }
  }
}
