import { Types } from "mongoose";
import type { Redis } from "ioredis";
import { getLogger } from "@/lib/logger";
import { getRedis } from "@/lib/redis/client";
import { REDIS_KEY_PREFIX } from "@/server/config/constants";
import { oid } from "@/server/dto";
import { BlockedUserModel, ContactModel } from "@/server/models/social.model";
import { UserModel } from "@/server/models/user.model";
import { UserSettingsModel, type Visibility } from "@/server/models/user-settings.model";
import { emitToRoom } from "@/server/realtime/emitter";
import { getSocketServer } from "@/server/socket/socket-registry";
import type { AppSocket } from "@/server/socket/socket-events";
import type { PresenceDTO } from "@/types/chat";

/**
 * Distributed presence.
 *
 * A user can be connected from many tabs and devices, on any instance. Each
 * connection is a member of the sorted set `presence:sockets:<userId>` scored
 * by its expiry time; instances refresh their sockets with a heartbeat. The
 * user is online while at least one unexpired connection exists, so closing
 * one tab never marks them offline while another remains.
 *
 * If an instance crashes its sockets stop being refreshed and expire; a
 * cluster-wide sweeper (guarded by a Redis lock) then marks those users
 * offline. The set `presence:online` (userId → latest expiry) lets the sweeper
 * find candidates without scanning keys.
 *
 * Who receives updates: viewers subscribe explicitly (`presence_subscribe`)
 * and the server, after checking privacy settings and blocks, joins them to
 * exactly one of three rooms per target:
 *   presence:<id>:ol  may see online status and last seen
 *   presence:<id>:o   may see online status only
 *   presence:<id>:l   may see last seen only
 */

export const PRESENCE_HEARTBEAT_MS = 30_000;
export const PRESENCE_TTL_MS = 75_000;

const K = {
  sockets: (userId: string) => `${REDIS_KEY_PREFIX}presence:sockets:${userId}`,
  online: `${REDIS_KEY_PREFIX}presence:online`,
  sweepLock: `${REDIS_KEY_PREFIX}presence:sweep-lock`,
  inCall: (userId: string) => `${REDIS_KEY_PREFIX}call:user:${userId}`,
};

const ROOM_SUFFIXES = ["ol", "o", "l"] as const;
type RoomSuffix = (typeof ROOM_SUFFIXES)[number];
export const presenceRoom = (userId: string, suffix: RoomSuffix) => `presence:${userId}:${suffix}`;

const CONNECT_SCRIPT = `
redis.call("ZREMRANGEBYSCORE", KEYS[1], "-inf", ARGV[3])
local before = redis.call("ZCARD", KEYS[1])
redis.call("ZADD", KEYS[1], ARGV[2], ARGV[1])
redis.call("PEXPIRE", KEYS[1], ARGV[5])
redis.call("ZADD", KEYS[2], ARGV[2], ARGV[4])
return before
`;

const DISCONNECT_SCRIPT = `
redis.call("ZREM", KEYS[1], ARGV[1])
redis.call("ZREMRANGEBYSCORE", KEYS[1], "-inf", ARGV[2])
local remaining = redis.call("ZCARD", KEYS[1])
if remaining == 0 then
  redis.call("ZREM", KEYS[2], ARGV[3])
end
return remaining
`;

interface Visibilities {
  online: boolean;
  lastSeen: boolean;
}

function roomFor(v: Visibilities): RoomSuffix | null {
  if (v.online && v.lastSeen) return "ol";
  if (v.online) return "o";
  if (v.lastSeen) return "l";
  return null;
}

function allows(setting: Visibility, isContactOfTarget: boolean): boolean {
  return setting === "everyone" || (setting === "contacts" && isContactOfTarget);
}

function redis(): Redis {
  return getRedis();
}

export const presenceService = {
  /** Registers a connection. Returns true when this made the user come online. */
  async connect(userId: string, socketId: string): Promise<boolean> {
    const now = Date.now();
    const before = (await redis().eval(
      CONNECT_SCRIPT,
      2,
      K.sockets(userId),
      K.online,
      socketId,
      now + PRESENCE_TTL_MS,
      now,
      userId,
      PRESENCE_TTL_MS * 2,
    )) as number;
    if (before === 0) {
      this.broadcast(userId, { online: true, lastSeenAt: null });
      return true;
    }
    return false;
  },

  /** Removes a connection. Returns true when this was the user's last connection. */
  async disconnect(userId: string, socketId: string): Promise<boolean> {
    const remaining = (await redis().eval(DISCONNECT_SCRIPT, 2, K.sockets(userId), K.online, socketId, Date.now(), userId)) as number;
    if (remaining === 0) {
      await this.markOffline(userId);
      return true;
    }
    return false;
  },

  /** Refreshes the expiry of this instance's connections. */
  async heartbeat(entries: Array<{ userId: string; socketId: string }>): Promise<void> {
    if (entries.length === 0) return;
    const expiry = Date.now() + PRESENCE_TTL_MS;
    const pipeline = redis().pipeline();
    for (const { userId, socketId } of entries) {
      pipeline.zadd(K.sockets(userId), expiry, socketId);
      pipeline.pexpire(K.sockets(userId), PRESENCE_TTL_MS * 2);
      pipeline.zadd(K.online, expiry, userId);
    }
    await pipeline.exec();
  },

  /** Marks users offline whose connections all expired (e.g. their instance crashed). */
  async sweep(instanceId: string): Promise<number> {
    const locked = await redis().set(K.sweepLock, instanceId, "PX", PRESENCE_HEARTBEAT_MS - 1_000, "NX");
    if (locked !== "OK") return 0;
    const now = Date.now();
    const candidates = await redis().zrangebyscore(K.online, "-inf", now, "LIMIT", 0, 500);
    let swept = 0;
    for (const userId of candidates) {
      await redis().zremrangebyscore(K.sockets(userId), "-inf", now);
      if ((await redis().zcard(K.sockets(userId))) === 0) {
        await redis().zrem(K.online, userId);
        await this.markOffline(userId);
        swept++;
      }
    }
    return swept;
  },

  async markOffline(userId: string): Promise<void> {
    const lastSeenAt = new Date();
    await UserModel.updateOne({ _id: oid(userId) }, { $set: { lastSeenAt } });
    this.broadcast(userId, { online: false, lastSeenAt: lastSeenAt.toISOString() });
  },

  /** Sends a presence change to each subscriber, trimmed to what that subscriber may see. */
  broadcast(userId: string, state: { online: boolean; lastSeenAt: string | null; inCall?: boolean }): void {
    const inCall = state.inCall;
    emitToRoom(presenceRoom(userId, "ol"), "presence_update", { userId, online: state.online, lastSeenAt: state.lastSeenAt, inCall });
    emitToRoom(presenceRoom(userId, "o"), "presence_update", { userId, online: state.online, lastSeenAt: null, inCall });
    if (!state.online) {
      emitToRoom(presenceRoom(userId, "l"), "presence_update", { userId, online: null, lastSeenAt: state.lastSeenAt });
    }
  },

  async isOnline(userIds: string[]): Promise<Map<string, boolean>> {
    const now = Date.now();
    const result = new Map<string, boolean>();
    if (userIds.length === 0) return result;
    const pipeline = redis().pipeline();
    for (const id of userIds) pipeline.zscore(K.online, id);
    const replies = (await pipeline.exec()) ?? [];
    userIds.forEach((id, i) => {
      const score = replies[i]?.[1] as string | null;
      result.set(id, score !== null && score !== undefined && Number(score) > now);
    });
    return result;
  },

  async setInCall(userId: string, callId: string | null, ttlMs = 4 * 60 * 60 * 1000): Promise<void> {
    if (callId) await redis().set(K.inCall(userId), callId, "PX", ttlMs);
    else await redis().del(K.inCall(userId));
    const online = (await this.isOnline([userId])).get(userId) ?? false;
    if (online) this.broadcast(userId, { online: true, lastSeenAt: null, inCall: !!callId });
  },

  async getActiveCall(userId: string): Promise<string | null> {
    return redis().get(K.inCall(userId));
  },

  /** What `viewerId` may see about each target, based on privacy settings, contacts and blocks. */
  async visibilities(viewerId: string, targetIds: string[]): Promise<Map<string, Visibilities>> {
    const targets = targetIds.filter((id) => id !== viewerId && Types.ObjectId.isValid(id));
    const result = new Map<string, Visibilities>();
    if (targets.length === 0) return result;
    const targetOids = targets.map(oid);
    const viewer = oid(viewerId);
    const [settings, contactOf, blocks] = await Promise.all([
      UserSettingsModel.find({ userId: { $in: targetOids } }, { userId: 1, privacy: 1 }).lean(),
      // Targets that have the viewer in their contacts.
      ContactModel.find({ ownerId: { $in: targetOids }, contactId: viewer }, { ownerId: 1 }).lean(),
      BlockedUserModel.find(
        {
          $or: [
            { blockerId: viewer, blockedId: { $in: targetOids } },
            { blockedId: viewer, blockerId: { $in: targetOids } },
          ],
        },
        { blockerId: 1, blockedId: 1 },
      ).lean(),
    ]);
    const settingsBy = new Map(settings.map((s) => [s.userId.toString(), s.privacy]));
    const contactSet = new Set(contactOf.map((c) => c.ownerId.toString()));
    const blockedSet = new Set(blocks.flatMap((b) => [b.blockerId.toString(), b.blockedId.toString()]));

    for (const id of targets) {
      if (blockedSet.has(id)) {
        result.set(id, { online: false, lastSeen: false });
        continue;
      }
      const privacy = settingsBy.get(id) ?? { online: "everyone", lastSeen: "everyone" };
      const isContact = contactSet.has(id);
      result.set(id, { online: allows(privacy.online, isContact), lastSeen: allows(privacy.lastSeen, isContact) });
    }
    return result;
  },

  /** Joins the socket to the permitted presence rooms and returns a snapshot. */
  async subscribe(socket: AppSocket, targetIds: string[]): Promise<PresenceDTO[]> {
    const visibilities = await this.visibilities(socket.data.userId, targetIds);
    const ids = Array.from(visibilities.keys());
    const [online, users, calls] = await Promise.all([
      this.isOnline(ids),
      UserModel.find({ _id: { $in: ids.map(oid) } }, { lastSeenAt: 1 }).lean(),
      ids.length ? redis().mget(ids.map(K.inCall)) : Promise.resolve([] as (string | null)[]),
    ]);
    const lastSeen = new Map(users.map((u) => [u._id.toString(), u.lastSeenAt]));

    const snapshot: PresenceDTO[] = [];
    ids.forEach((id, i) => {
      const v = visibilities.get(id)!;
      for (const suffix of ROOM_SUFFIXES) void socket.leave(presenceRoom(id, suffix));
      const room = roomFor(v);
      if (room) void socket.join(presenceRoom(id, room));
      const isOnline = online.get(id) ?? false;
      snapshot.push({
        userId: id,
        online: v.online ? isOnline : null,
        lastSeenAt: v.lastSeen && !isOnline ? (lastSeen.get(id)?.toISOString() ?? null) : null,
        inCall: v.online && isOnline ? !!calls[i] : undefined,
      });
    });
    return snapshot;
  },

  unsubscribe(socket: AppSocket, targetIds: string[]): void {
    for (const id of targetIds) for (const suffix of ROOM_SUFFIXES) void socket.leave(presenceRoom(id, suffix));
  },

  /**
   * Privacy, contacts or blocks changed: drop everyone's subscription to this
   * user and ask them to subscribe again (which re-evaluates permissions).
   */
  async invalidateViewers(userId: string): Promise<void> {
    const io = getSocketServer();
    if (!io) return;
    const roomsForUser = ROOM_SUFFIXES.map((s) => presenceRoom(userId, s));
    io.to(roomsForUser).emit("presence_invalidate", { userId });
    io.in(roomsForUser).socketsLeave(roomsForUser);
  },
};

export function startPresenceMaintenance(instanceId: string): () => void {
  const timer = setInterval(() => {
    const io = getSocketServer();
    if (!io) return;
    const entries = Array.from(io.of("/").sockets.values(), (s) => ({ userId: s.data.userId, socketId: s.id }));
    presenceService
      .heartbeat(entries)
      .then(() => presenceService.sweep(instanceId))
      .catch((err: unknown) => getLogger().error({ err }, "Presence maintenance failed"));
  }, PRESENCE_HEARTBEAT_MS);
  timer.unref();
  return () => clearInterval(timer);
}
