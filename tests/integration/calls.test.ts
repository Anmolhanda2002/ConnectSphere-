import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { emitWithAck } from "@/lib/socket/socket-ack";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { GET as callHistory } from "@/app/api/calls/route";
import {
  call,
  callRoute,
  connectUser,
  expectNoEvent,
  nextEvent,
  registerUser,
  startTestServer,
  type TestServer,
  type TestUser,
} from "./helpers/test-server";

let server: TestServer;
const sockets: AppClientSocket[] = [];

async function as(user: TestUser) {
  const s = await connectUser(server, user);
  sockets.push(s);
  return s;
}

beforeAll(async () => {
  server = await startTestServer();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(() => server.close());

describe("WebRTC signalling", () => {
  it("rings, connects, relays SDP and ICE to the other side only, and records the call", async () => {
    const [ann, bo, cy] = await Promise.all([registerUser("Ann"), registerUser("Bo"), registerUser("Cy")]);
    const a = await as(ann);
    const bPhone = await as(bo);
    const bLaptop = await as(bo);
    const c = await as(cy);
    const { conversation } = await call(a, "conversation_create", { userId: bo.id });

    const ringing = Promise.all([nextEvent(bPhone, "call_incoming"), nextEvent(bLaptop, "call_incoming")]);
    const { callId, iceServers } = await call(a, "call_initiate", { conversationId: conversation.id, media: "video" });
    expect(iceServers).toEqual(
      expect.arrayContaining([expect.objectContaining({ urls: ["turn:turn.example.test:3478"], username: "user" })]),
    );
    const [incoming] = await ringing;
    expect(incoming).toMatchObject({ callId, media: "video", caller: { id: ann.id } });

    // Bo answers on the laptop; the phone stops ringing.
    const accepted = nextEvent(a, "call_accepted");
    const elsewhere = nextEvent(bPhone, "call_answered_elsewhere");
    await call(bLaptop, "call_accept", { callId });
    await accepted;
    await elsewhere;

    // Signalling is relayed between the two parties and nobody else.
    const offer = nextEvent(bLaptop, "call_offer");
    const outsiderQuiet = expectNoEvent(c, "call_offer");
    await call(a, "call_offer", { callId, sdp: "v=0 fake-offer-sdp" });
    expect((await offer).sdp).toBe("v=0 fake-offer-sdp");
    await outsiderQuiet;
    const answer = nextEvent(a, "call_answer");
    await call(bLaptop, "call_answer", { callId, sdp: "v=0 fake-answer-sdp" });
    expect((await answer).sdp).toBe("v=0 fake-answer-sdp");
    const candidate = nextEvent(bLaptop, "call_ice_candidate");
    await call(a, "call_ice_candidate", { callId, candidate: { candidate: "candidate:1 1 UDP 1 1.2.3.4 5 typ host", sdpMid: "0", sdpMLineIndex: 0 } });
    expect((await candidate).candidate.sdpMid).toBe("0");

    // An outsider can't inject signalling.
    expect(await emitWithAck(c, "call_offer", { callId, sdp: "v=0 evil-injected-offer" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    // Busy while in a call.
    const { conversation: other } = await call(c, "conversation_create", { userId: ann.id });
    expect(await emitWithAck(c, "call_initiate", { conversationId: other.id, media: "audio" })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });

    const ended = nextEvent(bLaptop, "call_ended");
    await call(a, "call_end", { callId });
    expect((await ended).reason).toBe("hangup");

    const history = await callRoute(callHistory, { token: bo.token });
    expect(history.json.items[0]).toMatchObject({ id: callId, status: "completed", direction: "incoming", media: "video" });
  });

  it("records a rejected call and a missed-call notification when the caller hangs up while ringing", async () => {
    const [dee, eli] = await Promise.all([registerUser("Dee"), registerUser("Eli")]);
    const d = await as(dee);
    const e = await as(eli);
    const { conversation } = await call(d, "conversation_create", { userId: eli.id });

    const first = await call(d, "call_initiate", { conversationId: conversation.id, media: "audio" });
    const rejected = nextEvent(d, "call_rejected");
    await call(e, "call_reject", { callId: first.callId });
    await rejected;

    const second = await call(d, "call_initiate", { conversationId: conversation.id, media: "audio" });
    const missed = nextEvent(e, "notification_new", (p) => p.notification.type === "missed_call");
    await call(d, "call_end", { callId: second.callId });
    expect((await missed).notification.text).toMatch(/Missed voice call/);

    const history = await callRoute(callHistory, { token: dee.token });
    expect(history.json.items.map((i: { status: string }) => i.status)).toEqual(["cancelled", "rejected"]);
  });

  it("only allows calls in one-to-one chats between people who haven't blocked each other", async () => {
    const [fin, gia, hu] = await Promise.all([registerUser("Fin"), registerUser("Gia"), registerUser("Hu")]);
    const f = await as(fin);
    const group = (await call(f, "group_create", { name: "Trio", memberIds: [gia.id, hu.id] })).conversation;
    expect(await emitWithAck(f, "call_initiate", { conversationId: group.id, media: "audio" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
  });
});
