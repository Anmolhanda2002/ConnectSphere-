import { route } from "@/server/http/api";
import { getIceServers } from "@/server/services/call.service";

/** STUN/TURN configuration for WebRTC. Credentials are only given to signed-in users. */
export const GET = route({}, async () => ({ iceServers: getIceServers() }));
