import { Client, type StompSubscription } from "@stomp/stompjs";
import { useStore } from "../store/useStore";
import { api } from "./api";
import { quoteBuffer } from "./quoteBuffer";

type Handler = (body: unknown) => void;
interface Entry {
  dest: string;
  handler: Handler;
  sub?: StompSubscription;
}

const entries = new Set<Entry>();
let client: Client | null = null;

function attach(e: Entry) {
  if (!client?.connected) return;
  e.sub = client.subscribe(e.dest, (m) => {
    try {
      e.handler(JSON.parse(m.body));
    } catch (err) {
      console.error("bad STOMP payload", e.dest, err);
    }
  });
}

/** Subscribe to a topic; survives reconnects. Returns unsubscribe fn. */
export function subscribeTopic(dest: string, handler: Handler): () => void {
  const e: Entry = { dest, handler };
  entries.add(e);
  attach(e);
  return () => {
    entries.delete(e);
    try {
      e.sub?.unsubscribe();
    } catch {
      /* socket may already be closed */
    }
  };
}

/** Snapshot refetch closes any gap after (re)connect. */
export async function refetchSnapshot() {
  try {
    const { quotes } = await api.quotes();
    // resetSeq: server restart may restart seq counters.
    for (const q of quotes) quoteBuffer.push(q, { resetSeq: true });
  } catch (err) {
    console.warn("quote snapshot failed", err);
  }
  const selected = useStore.getState().selected;
  if (selected) {
    try {
      const q = await api.quote(selected);
      quoteBuffer.push(q, { resetSeq: true });
    } catch {
      /* ignore selected quote refetch error */
    }
  }
}

export function startRealtime(token?: string | null) {
  if (client) return;
  const { setStatus, authToken } = useStore.getState();
  const activeToken = token !== undefined ? token : authToken;
  client = new Client({
    brokerURL: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
    connectHeaders: activeToken
      ? { Authorization: `Bearer ${activeToken}` }
      : {},
    reconnectDelay: 2000,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
  });
  client.onConnect = () => {
    setStatus("connected");
    entries.forEach(attach);
    void refetchSnapshot();
  };
  client.onWebSocketClose = () => setStatus("disconnected");
  client.onStompError = (f) =>
    console.error("STOMP error", f.headers["message"]);
  setStatus("connecting");
  client.activate();
}

export async function restartRealtime(token?: string | null) {
  if (client) {
    const prev = client;
    client = null;
    entries.forEach((e) => {
      e.sub = undefined;
    });
    await prev.deactivate();
  }
  startRealtime(token);
}

export function stopRealtime() {
  entries.forEach((e) => {
    e.sub = undefined;
  });
  void client?.deactivate();
  client = null;
}
