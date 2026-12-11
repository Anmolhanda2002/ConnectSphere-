import type {
  AckResponse,
  AppClientSocket,
  ClientEventName,
  ClientEventPayload,
  ClientEventResponse,
} from "./socket-events";

export const DEFAULT_ACK_TIMEOUT_MS = 10_000;

/**
 * Emits an event and waits for the server's acknowledgement.
 *
 * Never throws: a missing acknowledgement becomes `{ ok: false, code: "TIMEOUT" }`
 * so callers handle every outcome through one envelope. A timeout does not
 * mean the server did nothing — operations that must not repeat carry
 * idempotency keys (Phase 3).
 */
export async function emitWithAck<E extends ClientEventName>(
  socket: AppClientSocket,
  event: E,
  payload: ClientEventPayload<E>,
  timeoutMs = DEFAULT_ACK_TIMEOUT_MS,
): Promise<AckResponse<ClientEventResponse<E>>> {
  // socket.io-client cannot infer a generic event name; the signature above
  // carries the contract.
  const emitter = socket.timeout(timeoutMs) as unknown as {
    emitWithAck: (event: string, payload: unknown) => Promise<AckResponse<ClientEventResponse<E>>>;
  };
  try {
    return await emitter.emitWithAck(event, payload);
  } catch {
    return {
      ok: false,
      error: { code: "TIMEOUT", message: `No acknowledgement for "${event}" within ${timeoutMs}ms` },
    };
  }
}
