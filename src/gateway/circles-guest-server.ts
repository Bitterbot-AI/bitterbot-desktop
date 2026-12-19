import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { GuestDecisions } from "../circles/guest-decisions.js";
import { guestHtml, guestClient, guestCss } from "./circles-guest-page.js";

let activeOrigin: string | undefined;
export function guestOrigin() {
  return activeOrigin;
}

// The guest app has its own origin. Never mount it on the control UI, its
// credential handoff route or the generic gateway RPC transport.
export async function startGuestServer(
  port: number,
  getHost: () => Promise<GuestDecisions | null>,
  external?: string,
) {
  if (!Number.isInteger(port) || port < 0 || port > 65535 || activeOrigin)
    throw new Error("Invalid guest server port");
  if (external && (new URL(external).origin !== external || !external.startsWith("https://")))
    throw new Error("Use a dedicated HTTPS origin");
  let origin = "";
  let minute = 0,
    requests = 0;
  const byTicket = new Map<string, number>();
  async function serve(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const send = (code: number, body = "", type = "text/plain") => {
      res.writeHead(code, { "Content-Type": type + "; charset=utf-8" });
      res.end(body);
    };
    if (!origin || req.headers.host !== new URL(origin).host) return send(403);
    if (req.method === "GET") {
      if (req.url === "/") return send(200, guestHtml, "text/html");
      if (req.url === "/guest.js") return send(200, guestClient, "text/javascript");
      if (req.url === "/guest.css") return send(200, guestCss, "text/css");
      return send(404);
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.headers["content-type"] !== "application/json"
    )
      return send(403);
    const op = /^\/(claim|status|answer)$/.exec(req.url ?? "")?.[1];
    if (!op) return send(404);
    const now = Math.floor(Date.now() / 60000);
    if (now !== minute) {
      minute = now;
      requests = 0;
      byTicket.clear();
    }
    if (++requests > 240) return send(429);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) return send(413);
      chunks.push(chunk);
    }
    try {
      const p = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      if (typeof p.id !== "string" || !/^[a-f0-9]{32}$/.test(p.id)) return send(400);
      const n = (byTicket.get(p.id) ?? 0) + 1;
      byTicket.set(p.id, n);
      if (n > 35) return send(429);
      const host = await getHost();
      if (!host) return send(503);
      const result = await host.browser(op, p);
      send(200, JSON.stringify(result), "application/json");
    } catch {
      send(409);
    }
  }
  const server = createServer(
    { requestTimeout: 12000, headersTimeout: 10000, maxHeaderSize: 8192 },
    (req, res) => {
      void serve(req, res).catch(() => {
        res.destroy();
      });
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Guest address unavailable");
  origin = external || "http://127.0.0.1:" + address.port;
  activeOrigin = origin;
  return {
    origin,
    close: () => {
      activeOrigin = undefined;
      origin = "";
      server.close();
      server.closeAllConnections();
    },
  };
}
