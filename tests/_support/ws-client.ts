// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// WebSocket client for route tests. It records every message and the close
// event from the moment the socket is created. A listener that is only attached
// while a test waits loses whatever arrives between two waits, and the server
// often sends two frames, or a frame and a close, back to back.

import { assertEquals } from "@std/assert";

type Message = Record<string, unknown>;

interface Inbox {
  readonly messages: Message[];
  readonly closed: Promise<CloseEvent>;
  waiter: ((message: Message) => void) | null;
}

const inboxes = new WeakMap<WebSocket, Inbox>();

function inboxOf(ws: WebSocket): Inbox {
  const inbox = inboxes.get(ws);
  if (!inbox) throw new Error("Open the socket with openWs()");
  return inbox;
}

/** Opens a WebSocket to the server on `port` and waits for the connection. */
export function openWs(port: number): Promise<WebSocket> {
  const ws = new WebSocket(`ws://localhost:${port}/api/ws`);
  const inbox: Inbox = {
    messages: [],
    closed: new Promise((resolve) => ws.addEventListener("close", resolve, { once: true })),
    waiter: null,
  };
  inboxes.set(ws, inbox);
  ws.addEventListener("message", (event: MessageEvent) => {
    const message = JSON.parse(event.data as string) as Message;
    if (inbox.waiter) inbox.waiter(message);
    else inbox.messages.push(message);
  });
  return new Promise((resolve, reject) => {
    ws.onopen = () => resolve(ws);
    ws.onerror = reject;
  });
}

/** Returns the next unread message, waiting for it if none has arrived yet. */
export async function readMessage(ws: WebSocket, timeoutMs = 2000): Promise<Message> {
  const inbox = inboxOf(ws);
  if (inbox.waiter) throw new Error("Another readMessage() is still waiting");
  const unread = inbox.messages.shift();
  if (unread) return unread;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Message>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Timeout waiting for message")), timeoutMs);
      inbox.waiter = (message) => {
        // Cleared here, not after the await: the next message may come first.
        inbox.waiter = null;
        resolve(message);
      };
    });
  } finally {
    clearTimeout(timer);
    inbox.waiter = null;
  }
}

/** Reads messages until one has the expected type, skipping at most `attempts - 1`. */
export async function readUntilType(
  ws: WebSocket,
  expectedType: string,
  attempts = 6,
  timeoutMs = 2500,
): Promise<Message> {
  for (let i = 0; i < attempts; i++) {
    const message = await readMessage(ws, timeoutMs);
    if (message.type === expectedType) return message;
  }
  throw new Error(`Did not receive ${expectedType}`);
}

/** Returns the close event, also when the socket has already closed. */
export async function waitForClose(ws: WebSocket, timeoutMs = 2000): Promise<CloseEvent> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Timeout waiting for close")), timeoutMs);
  });
  try {
    return await Promise.race([inboxOf(ws).closed, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Authenticates with the passphrase `test-pass` and asserts `auth:ok`. */
export async function authenticate(ws: WebSocket): Promise<void> {
  ws.send(JSON.stringify({ type: "auth", passphrase: "test-pass" }));
  const message = await readMessage(ws);
  assertEquals(message.type, "auth:ok");
}
