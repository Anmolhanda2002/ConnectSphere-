import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emitWithAck } from "@/lib/socket/socket-ack";
import { createSocketClient } from "@/lib/socket/socket-client";
import { SOCKET_PATH } from "@/types/socket";

// A bare server that receives events but never acknowledges them.
let url = "";
let io: Server;

beforeAll(async () => {
  const httpServer = createServer();
  io = new Server(httpServer, { path: SOCKET_PATH });
  io.on("connection", (socket) => socket.on("system_ping", () => undefined));
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => io.close(() => resolve())));

describe("emitWithAck", () => {
  it("turns a missing acknowledgement into a TIMEOUT result instead of throwing", async () => {
    const socket = createSocketClient({ url });
    socket.connect();
    await new Promise<void>((resolve) => socket.once("connect", () => resolve()));

    const result = await emitWithAck(socket, "system_ping", { sentAt: 1 }, 200);
    expect(result).toMatchObject({ ok: false, error: { code: "TIMEOUT" } });
    socket.disconnect();
  });
});
