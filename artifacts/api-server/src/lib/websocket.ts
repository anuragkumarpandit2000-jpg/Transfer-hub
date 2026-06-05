import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import { logger } from "./logger";

interface PeerInfo {
  ws: WebSocket;
  sessionCode: string | null;
  deviceName: string | null;
}

const peers = new Map<string, PeerInfo>();
const rooms = new Map<string, Set<string>>();

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws) => {
    const peerId = Math.random().toString(36).slice(2);
    const peer: PeerInfo = { ws, sessionCode: null, deviceName: null };
    peers.set(peerId, peer);

    logger.info({ peerId }, "WebSocket peer connected");

    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString());
        handleMessage(peerId, peer, msg);
      } catch (e) {
        logger.warn({ err: e }, "Failed to parse WS message");
      }
    });

    ws.on("close", () => {
      if (peer.sessionCode) {
        const room = rooms.get(peer.sessionCode);
        if (room) {
          room.delete(peerId);
          broadcast(peer.sessionCode, peerId, {
            type: "peer-left",
            deviceName: peer.deviceName,
          });
          if (room.size === 0) {
            rooms.delete(peer.sessionCode);
          }
        }
      }
      peers.delete(peerId);
      logger.info({ peerId }, "WebSocket peer disconnected");
    });

    ws.on("error", (err) => {
      logger.error({ err, peerId }, "WebSocket error");
    });

    send(ws, { type: "connected", peerId });
  });

  logger.info("WebSocket server setup at /ws");
}

function handleMessage(peerId: string, peer: PeerInfo, msg: Record<string, unknown>) {
  const type = msg.type as string;

  if (type === "join") {
    const code = msg.code as string;
    const deviceName = (msg.deviceName as string) ?? null;
    peer.sessionCode = code;
    peer.deviceName = deviceName;

    if (!rooms.has(code)) {
      rooms.set(code, new Set());
    }
    const room = rooms.get(code)!;
    room.add(peerId);

    send(peer.ws, { type: "joined", code, roomSize: room.size });
    broadcast(code, peerId, { type: "peer-joined", deviceName });
    return;
  }

  if (type === "offer" || type === "answer" || type === "ice-candidate") {
    if (!peer.sessionCode) return;
    broadcast(peer.sessionCode, peerId, msg);
    return;
  }

  if (type === "file-meta") {
    if (!peer.sessionCode) return;
    broadcast(peer.sessionCode, peerId, {
      type: "file-meta",
      name: msg.name,
      size: msg.size,
      fileType: msg.fileType,
      fileId: msg.fileId,
    });
    return;
  }

  if (type === "file-chunk") {
    if (!peer.sessionCode) return;
    broadcast(peer.sessionCode, peerId, msg);
    return;
  }

  if (type === "file-done") {
    if (!peer.sessionCode) return;
    broadcast(peer.sessionCode, peerId, {
      type: "file-done",
      fileId: msg.fileId,
      name: msg.name,
    });
    return;
  }

  if (type === "ping") {
    send(peer.ws, { type: "pong" });
    return;
  }
}

function send(ws: WebSocket, msg: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(code: string, fromPeerId: string, msg: unknown) {
  const room = rooms.get(code);
  if (!room) return;
  for (const pid of room) {
    if (pid === fromPeerId) continue;
    const p = peers.get(pid);
    if (p) send(p.ws, msg);
  }
}
