const fs = require("node:fs");
const { randomInt, randomUUID } = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const { Server } = require("socket.io");

const PORT = Number(process.env.PORT || 3000);
const TLS_KEY = process.env.TLS_KEY;
const TLS_CERT = process.env.TLS_CERT;

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

if (Boolean(TLS_KEY) !== Boolean(TLS_CERT)) {
  throw new Error("Set both TLS_KEY and TLS_CERT to enable HTTPS.");
}

const app = express();
// Endpoint sederhana ini dipakai untuk memastikan server sudah hidup.
app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});
// Sajikan HTML, CSS, dan JavaScript browser dari folder public.
app.use(express.static(path.join(__dirname, "public")));

const server = TLS_KEY
  ? https.createServer(
      {
        key: fs.readFileSync(TLS_KEY),
        cert: fs.readFileSync(TLS_CERT),
      },
      app,
    )
  : http.createServer(app);

const io = new Server(server);
// Queue menjaga urutan pengguna yang menunggu; Set mempercepat pengecekan duplikasi.
const waitingQueue = [];
const waitingSet = new Set();
// Map menyimpan pasangan aktif dan room Socket.IO khusus untuk tiap pasangan.
const partners = new Map();
const pairRooms = new Map();
// Room privat menyimpan kode yang belum dipakai beserta socket pemiliknya.
const privateRooms = new Map();
const PRIVATE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PRIVATE_CODE_LENGTH = 6;

// Buat kode privat acak yang tidak ambigu dan belum digunakan.
function generatePrivateCode() {
  let code;
  do {
    code = Array.from({ length: PRIVATE_CODE_LENGTH }, () =>
      PRIVATE_CODE_ALPHABET[randomInt(PRIVATE_CODE_ALPHABET.length)],
    ).join("");
  } while (privateRooms.has(code));
  return code;
}

// Hapus room privat milik socket jika kode tersebut masih menunjuk ke socket ini.
function removePrivateRoom(socket) {
  const code = socket.data.privateRoomCode;
  if (code && privateRooms.get(code) === socket.id) {
    privateRooms.delete(code);
  }
  socket.data.privateRoomCode = null;
}

// Hapus socket dari kedua struktur antrean agar tidak tertinggal atau terduplikasi.
function removeFromWaiting(socketId) {
  waitingSet.delete(socketId);
  const index = waitingQueue.indexOf(socketId);
  if (index !== -1) {
    waitingQueue.splice(index, 1);
  }
}

// Ambil objek socket dari daftar koneksi Socket.IO yang masih aktif.
function getSocket(socketId) {
  return io.sockets.sockets.get(socketId);
}

// Lepaskan larangan pasangan sementara yang dibuat saat pengguna menekan Next.
function clearAvoidance(socket) {
  const avoidedSocket = socket.data.blockedPeerId
    ? getSocket(socket.data.blockedPeerId)
    : undefined;

  if (avoidedSocket?.data.blockedPeerId === socket.id) {
    avoidedSocket.data.blockedPeerId = null;
  }
  socket.data.blockedPeerId = null;
}

// Pastikan kedua socket layak dipasangkan dan tidak sedang menghindari satu sama lain.
function canPair(first, second) {
  return (
    first &&
    second &&
    first.id !== second.id &&
    first.data.joined &&
    second.data.joined &&
    !partners.has(first.id) &&
    !partners.has(second.id) &&
    first.data.blockedPeerId !== second.id &&
    second.data.blockedPeerId !== first.id
  );
}

// Putuskan relasi dan room Socket.IO untuk satu pasangan tanpa menutup koneksi socket.
function unpair(firstId, secondId) {
  const roomId = pairRooms.get(firstId);
  const first = getSocket(firstId);
  const second = getSocket(secondId);
  partners.delete(firstId);
  partners.delete(secondId);
  pairRooms.delete(firstId);
  pairRooms.delete(secondId);
  if (first) {
    first.data.privateChat = false;
  }
  if (second) {
    second.data.privateChat = false;
  }

  if (roomId) {
    first?.leave(roomId);
    second?.leave(roomId);
  }
}

// Hubungkan dua pengguna di room khusus, lalu tentukan siapa yang memulai WebRTC offer.
function pair(first, second, isPrivate = false) {
  removeFromWaiting(first.id);
  removeFromWaiting(second.id);
  clearAvoidance(first);
  clearAvoidance(second);
  first.data.privateChat = isPrivate;
  second.data.privateChat = isPrivate;
  const roomId = `pair:${randomUUID()}`;
  first.join(roomId);
  second.join(roomId);
  partners.set(first.id, second.id);
  partners.set(second.id, first.id);
  pairRooms.set(first.id, roomId);
  pairRooms.set(second.id, roomId);

  first.emit("matched", { peerId: second.id, initiator: false });
  second.emit("matched", { peerId: first.id, initiator: true });
}

// Cari dua pengguna antrean yang dapat dipasangkan; ulangi sampai tidak ada pasangan lagi.
function matchWaitingUsers() {
  let paired = true;

  while (paired) {
    paired = false;
    for (let firstIndex = 0; firstIndex < waitingQueue.length; firstIndex += 1) {
      const first = getSocket(waitingQueue[firstIndex]);
      if (!first || !first.data.joined) {
        removeFromWaiting(waitingQueue[firstIndex]);
        firstIndex -= 1;
        continue;
      }

      for (let secondIndex = firstIndex + 1; secondIndex < waitingQueue.length; secondIndex += 1) {
        const second = getSocket(waitingQueue[secondIndex]);
        if (!second || !second.data.joined) {
          removeFromWaiting(waitingQueue[secondIndex]);
          secondIndex -= 1;
          continue;
        }

        if (canPair(first, second)) {
          pair(first, second);
          paired = true;
          break;
        }
      }
      if (paired) {
        break;
      }
    }
  }
}

// Masukkan pengguna yang memenuhi syarat ke antrean dan mulai proses pencocokan.
function enqueue(socket) {
  if (!socket.connected || !socket.data.joined || partners.has(socket.id)) {
    return;
  }

  if (!waitingSet.has(socket.id)) {
    waitingQueue.push(socket.id);
    waitingSet.add(socket.id);
  }

  matchWaitingUsers();
  if (waitingSet.has(socket.id)) {
    socket.emit("waiting");
  }
}

// Inisialisasi status setiap browser dan daftarkan event signaling/matchmaking-nya.
io.on("connection", (socket) => {
  socket.data.joined = false;
  socket.data.blockedPeerId = null;
  socket.data.privateRoomCode = null;
  socket.data.privateChat = false;

  // Bergabung ke matchmaking acak; room privat yang mungkin dimiliki akan dibatalkan.
  socket.on("join", () => {
    removePrivateRoom(socket);
    socket.data.privateChat = false;
    socket.data.joined = true;
    enqueue(socket);
  });

  // Buat kode room privat baru, tanpa memasukkan pemilik ke antrean acak.
  socket.on("create-private-room", () => {
    if (partners.has(socket.id)) {
      socket.emit("private-room-error", {
        message: "Finish your current chat before creating a private room.",
      });
      return;
    }

    socket.data.joined = true;
    removeFromWaiting(socket.id);
    removePrivateRoom(socket);
    const code = generatePrivateCode();
    privateRooms.set(code, socket.id);
    socket.data.privateRoomCode = code;
    socket.emit("private-room-created", { code });
  });

  // Validasi kode tamu, cari pemilik yang tersedia, lalu pasangkan secara privat.
  socket.on("join-private-room", (payload) => {
    const code =
      typeof payload?.code === "string" ? payload.code.trim().toUpperCase() : "";
    if (partners.has(socket.id)) {
      socket.emit("private-room-error", {
        message: "Finish your current chat before joining a private room.",
      });
      return;
    }
    socket.data.joined = true;
    if (!new RegExp(`^[${PRIVATE_CODE_ALPHABET}]{${PRIVATE_CODE_LENGTH}}$`).test(code)) {
      socket.emit("private-room-error", {
        message: "Enter a valid 6-character room code.",
      });
      return;
    }

    const hostId = privateRooms.get(code);
    const host = hostId ? getSocket(hostId) : undefined;
    if (!host || host.id === socket.id || !host.data.joined || partners.has(host.id)) {
      if (hostId && !host) {
        privateRooms.delete(code);
      }
      socket.emit("private-room-error", {
        message: "That private room is unavailable. Check the code and try again.",
      });
      return;
    }

    privateRooms.delete(code);
    host.data.privateRoomCode = null;
    removePrivateRoom(socket);
    removeFromWaiting(socket.id);
    socket.data.joined = true;
    pair(host, socket, true);
  });

  // Akhiri pasangan saat ini dan cari pasangan lain, sambil menghindari match ulang langsung.
  socket.on("next", () => {
    if (!socket.data.joined) {
      return;
    }

    removeFromWaiting(socket.id);
    const peerId = partners.get(socket.id);
    if (peerId) {
      const wasPrivateChat = socket.data.privateChat;
      unpair(socket.id, peerId);
      socket.data.blockedPeerId = peerId;

      const peer = getSocket(peerId);
      if (peer) {
        peer.data.blockedPeerId = socket.id;
        peer.emit("peer-disconnected", {
          reason: wasPrivateChat ? "private-ended" : "skipped",
        });
      }
      socket.emit("peer-disconnected", { reason: "skipped" });
      if (peer && !wasPrivateChat) {
        enqueue(peer);
      }
    }

    removePrivateRoom(socket);
    socket.data.privateChat = false;
    enqueue(socket);
  });

  // Teruskan SDP offer/answer dan ICE candidate hanya ke pasangan yang sedang aktif.
  for (const eventName of ["offer", "answer", "ice-candidate"]) {
    socket.on(eventName, (payload) => {
      const peerId = partners.get(socket.id);
      const roomId = pairRooms.get(socket.id);
      if (!peerId || !roomId) {
        socket.emit("signaling-error", {
          message: "There is no active chat partner for this signaling message.",
        });
        return;
      }

      socket.to(roomId).emit(eventName, payload);
    });
  }

  // Bersihkan data saat browser terputus dan kembalikan pasangan acak yang masih terhubung ke antrean.
  socket.on("disconnect", () => {
    removeFromWaiting(socket.id);
    removePrivateRoom(socket);
    clearAvoidance(socket);

    const peerId = partners.get(socket.id);
    if (!peerId) {
      return;
    }

    const wasPrivateChat = socket.data.privateChat;
    unpair(socket.id, peerId);
    const peer = getSocket(peerId);
    if (peer) {
      clearAvoidance(peer);
      peer.emit("peer-disconnected", {
        reason: wasPrivateChat ? "private-ended" : "disconnected",
      });
      if (!wasPrivateChat) {
        enqueue(peer);
      }
    }
  });
});

// Dengarkan semua antarmuka jaringan agar perangkat lain di LAN dapat mengakses aplikasi.
server.listen(PORT, "0.0.0.0", () => {
  const protocol = TLS_KEY ? "https" : "http";
  console.log(`Umingle is running at ${protocol}://localhost:${PORT}`);

  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((address) => address && address.family === "IPv4" && !address.internal)
    .map((address) => address.address);

  for (const address of addresses) {
    console.log(`LAN access: ${protocol}://${address}:${PORT}`);
  }

  if (!TLS_KEY) {
    console.log("LAN camera access requires HTTPS or a trusted-origin browser setting; see README.md.");
  }
});
