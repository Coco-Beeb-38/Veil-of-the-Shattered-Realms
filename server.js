import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use("/node_modules", express.static(path.join(__dirname, "node_modules")));
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function createRoom(code) {
  return {
    code,
    players: new Map(),
    chapter: 1,
    ending: null,
    choices: [],
    factions: { concord: 0, iron: 0, hollow: 0, corsairs: 0 },
    seeds: 0,
  };
}

function publicRoom(room) {
  return {
    code: room.code,
    chapter: room.chapter,
    ending: room.ending,
    choices: room.choices,
    factions: room.factions,
    seeds: room.seeds,
    players: [...room.players.values()].map(({ id, name, role, x, y, z, rotation }) => ({
      id, name, role, x, y, z, rotation,
    })),
  };
}

io.on("connection", (socket) => {
  socket.on("create_room", ({ name, role }, reply = () => {}) => {
    let code;
    do code = Math.random().toString(36).slice(2, 7).toUpperCase();
    while (rooms.has(code));

    const room = createRoom(code);
    room.players.set(socket.id, {
      id: socket.id, name: name?.slice(0, 20) || "Wayfinder", role: role || "Vanguard",
      x: 0, y: 0, z: 0, rotation: 0,
    });
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    reply({ ok: true, code, room: publicRoom(room) });
    io.to(code).emit("room_update", publicRoom(room));
  });

  socket.on("join_room", ({ code, name, role }, reply = () => {}) => {
    const normalized = code?.trim().toUpperCase();
    const room = rooms.get(normalized);
    if (!room) return reply({ ok: false, error: "Room not found" });
    if (room.players.size >= 4) return reply({ ok: false, error: "Room is full" });

    room.players.set(socket.id, {
      id: socket.id, name: name?.slice(0, 20) || "Wayfinder", role: role || "Vanguard",
      x: 0, y: 0, z: 0, rotation: 0,
    });
    socket.join(normalized);
    socket.data.roomCode = normalized;
    reply({ ok: true, code: normalized, room: publicRoom(room) });
    io.to(normalized).emit("room_update", publicRoom(room));
  });

  socket.on("move", (state) => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    const player = room?.players.get(socket.id);
    if (!player) return;
    player.x = Number(state.x) || 0;
    player.y = Number(state.y) || 0;
    player.z = Number(state.z) || 0;
    player.rotation = Number(state.rotation) || 0;
    socket.to(code).volatile.emit("player_moved", {
      id: socket.id, x: player.x, y: player.y, z: player.z, rotation: player.rotation,
    });
  });

  socket.on("chapter_vote", ({ choice, faction, seed }) => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    room.choices.push({ player: socket.id, choice, chapter: room.chapter });
    if (faction && room.factions[faction] !== undefined) room.factions[faction] += 1;
    if (seed) room.seeds = Math.min(5, room.seeds + 1);
    io.to(code).emit("story_choice", { choice, faction, seed, room: publicRoom(room) });
  });

  socket.on("advance_chapter", ({ chapter }) => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    room.chapter = Math.min(8, Math.max(1, Number(chapter) || room.chapter + 1));
    io.to(code).emit("room_update", publicRoom(room));
  });

  socket.on("set_ending", ({ ending }) => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    room.ending = ending;
    io.to(code).emit("room_update", publicRoom(room));
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    room.players.delete(socket.id);
    io.to(code).emit("room_update", publicRoom(room));
    if (!room.players.size) rooms.delete(code);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Veil server listening on http://localhost:${port}`));
