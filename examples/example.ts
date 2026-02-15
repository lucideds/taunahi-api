/**
 * Usage example for taunahi-api
 *
 * Run:  npx tsx src/example.ts
 *
 * Environment variables:
 *   TAUNAHI_SESSION  – your SESSION cookie value
 *   TAUNAHI_UUID     – the player UUID to control
 */

import "dotenv/config";
import { TaunahiClient } from "../src/client.js";

const SESSION = process.env.TAUNAHI_SESSION;
const UUID = process.env.TAUNAHI_UUID;

if (!SESSION || !UUID) {
  console.error("Set TAUNAHI_SESSION (full cookie string) and TAUNAHI_UUID in .env");
  process.exit(1);
}

const client = new TaunahiClient({ cookies: SESSION, verbose: false });

client.on("connected", () => {
  console.log("[+] WebSocket connected – heartbeats started");
});

client.on("heartbeat", () => {
  console.log("[heartbeat] heartbeat sent");
});

client.on("image", (url, time) => {
  console.log(`[Screenshot] ${url}  (server time: ${time})`);
});

client.on("scriptSelection", (scripts) => {
  console.log(`[Scripts] ${scripts.length} scripts available`);
});

client.on("message", (msg) => {
  console.log("[msg]", JSON.stringify(msg));
});

client.on("disconnected", (code, reason) => {
  console.log(`[-] Disconnected: ${code} ${reason}`);
});

client.on("error", (err) => {
  console.error("[!] Error:", err.message);
});

async function main() {
  // 1. Obtain API key
  console.log(`Requesting API key for UUID ${UUID}...`);
  const keyInfo = await client.createKey(UUID!);
  console.log(`API domain: ${keyInfo.apiDomain}`);
  console.log(`API key:    ${keyInfo.apiKey}`);

  // 2. Connect WebSocket (uses the key we just created)
  client.connect();

  // 3. Wait for connection, then demo the available commands
  client.once("connected", async () => {
    try {
      // == Take a screenshot ==
      const { url, time } = await client.screenshot();
      console.log(`\nScreenshot URL: ${url}`);
      console.log(`Timestamp:      ${new Date(time).toISOString()}`);

      // == List available scripts ==
      const scripts = await client.command("scriptSelection"); // Request script list from the server
      console.log(scripts);

      // Other commands you can use:

      await client.command("warp galatea");   // Run an in-game command
      await client.switchLobby();             // Switch to a different lobby
      await client.stopScript();              // Stop the running script
      await client.startScript("mangrove");   // Start a script by farm ID
      await client.disconnectPlayer();        // Disconnect from hypixel
      await client.reconnectPlayer();         // Reconnect to hypixel

    } catch (err) {
      console.error("Command failed:", err);
    }
  });

  // Keep the process alive – press Ctrl+C to exit
  process.on("SIGINT", () => {
    console.log("\nDisconnecting...");
    client.disconnect();
    process.exit(0);
  });
}

main().catch(console.error);
