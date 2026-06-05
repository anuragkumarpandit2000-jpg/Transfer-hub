import { Router } from "express";
import { v4 as uuidv4 } from "uuid";

const router = Router();

interface Session {
  id: string;
  code: string;
  deviceName: string | null;
  status: "waiting" | "connected" | "closed";
  createdAt: string;
  peerConnected: boolean;
}

const sessions = new Map<string, Session>();

function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function cleanupOldSessions() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [key, session] of sessions.entries()) {
    if (new Date(session.createdAt).getTime() < cutoff) {
      sessions.delete(key);
    }
  }
}

router.post("/sessions", (req, res) => {
  cleanupOldSessions();
  const { deviceName } = req.body ?? {};
  let code: string;
  let attempts = 0;
  do {
    code = generateCode();
    attempts++;
  } while (sessions.has(code) && attempts < 10);

  const session: Session = {
    id: uuidv4(),
    code,
    deviceName: deviceName ?? null,
    status: "waiting",
    createdAt: new Date().toISOString(),
    peerConnected: false,
  };
  sessions.set(code, session);

  res.status(201).json(session);
});

router.get("/sessions/:code", (req, res) => {
  const session = sessions.get(req.params.code);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json(session);
});

router.delete("/sessions/:code", (req, res) => {
  const session = sessions.get(req.params.code);
  if (session) {
    session.status = "closed";
    sessions.delete(req.params.code);
  }
  res.status(204).end();
});

export { sessions };
export default router;
