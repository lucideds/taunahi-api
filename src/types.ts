// ── Taunahi API Types ──

/** Options for creating a TaunahiClient */
export interface TaunahiClientOptions {
  /** Full cookie string (e.g. "cf_clearance=...; SESSION=...") */
  cookies: string;
  /** Base URL for the Taunahi website */
  baseUrl?: string;
  /** Enable verbose logging to console (default: false) */
  verbose?: boolean;
}

/** Body sent to create an API key */
export interface CreateKeyRequest {
  uuid: string;
}

/** Response from the createkey endpoint */
export interface CreateKeyResponse {
  success: boolean;
  apiDomain: string;
  apiKey: string;
}

/** Actions that can be sent over the WebSocket */
export type ActionType =
  | "screenshot"
  | "command"
  | "stopScript"
  | "switchLobby"
  | "disconnect"
  | "reconnect"
  | "scriptSelection"
  | "startScript"
  | (string & {});

/** A command sent over the WebSocket */
export interface WebSocketCommand {
  action: ActionType;
  data?: Record<string, unknown>;
}

// ── Inbound message types ──────────────────────────────────────────

/** Image response received from the WebSocket */
export interface ImageMessage {
  type: "image";
  data: {
    url: string;
    time: number;
  };
}

/** A script entry returned by the scriptSelection action */
export interface ScriptInfo {
  /** Human-readable script name */
  name: string;
  /** Identifier used to start this script (farmId) */
  id: string;
  /** Last-used timestamp (0 = never) */
  time: number;
}

/** Response to the scriptSelection action */
export interface ScriptSelectionMessage {
  type: "scriptSelection";
  data: {
    scripts: ScriptInfo[];
  };
}

/** Generic message received from the WebSocket */
export interface GenericMessage {
  type: string;
  data?: unknown;
}

/** Any message that can come from the WebSocket */
export type WebSocketMessage = ImageMessage | ScriptSelectionMessage | GenericMessage;

/** Events emitted by TaunahiClient */
export interface TaunahiEvents {
  connected: () => void;
  disconnected: (code: number, reason: string) => void;
  image: (url: string, time: number) => void;
  scriptSelection: (scripts: ScriptInfo[]) => void;
  message: (msg: WebSocketMessage) => void;
  error: (err: Error) => void;
  heartbeat: () => void;
}
