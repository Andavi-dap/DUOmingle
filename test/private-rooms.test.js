const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { after, afterEach, before, test } = require("node:test");
const { io } = require("socket.io-client");

const projectRoot = path.join(__dirname, "..");
const clients = new Set();
let serverProcess;
let serverPort;
let serverOutput = "";

async function findAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

function waitForEvent(socket, eventName, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handleEvent);
      reject(new Error(`Timed out waiting for "${eventName}".`));
    }, timeoutMs);

    function handleEvent(payload) {
      clearTimeout(timer);
      resolve(payload);
    }

    socket.once(eventName, handleEvent);
  });
}

async function connectClient() {
  const socket = io(`http://127.0.0.1:${serverPort}`, {
    forceNew: true,
    reconnection: false,
    timeout: 3000,
  });
  clients.add(socket);
  await waitForEvent(socket, "connect");
  return socket;
}

async function createPrivateRoom(socket) {
  const created = waitForEvent(socket, "private-room-created");
  socket.emit("create-private-room");
  return created;
}

before(async () => {
  serverPort = await findAvailablePort();
  serverProcess = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(serverPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.setEncoding("utf8").on("data", (chunk) => {
    serverOutput += chunk;
  });
  serverProcess.stderr.setEncoding("utf8").on("data", (chunk) => {
    serverOutput += chunk;
  });

  const deadline = Date.now() + 5000;
  let lastError = "No response from the health endpoint.";
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(
        `Signaling server exited with code ${serverProcess.exitCode}.\n${serverOutput}`,
      );
    }
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/health`);
      if (response.ok) {
        return;
      }
      lastError = `Health endpoint returned HTTP ${response.status}.`;
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `Signaling server did not become ready: ${lastError}\n${serverOutput}`,
  );
});

afterEach(() => {
  for (const socket of clients) {
    socket.disconnect();
  }
  clients.clear();
});

after(() => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
  }
});

test("the join form accepts lowercase private-room codes", () => {
  const html = fs.readFileSync(path.join(projectRoot, "public", "index.html"), "utf8");
  const pattern = html.match(/id="roomCodeInput"[\s\S]*?pattern="([^"]+)"/)?.[1];

  assert.ok(pattern, "The private-room input must define its code pattern.");
  assert.equal(new RegExp(`^(?:${pattern})$`).test("abcdef"), true);
});

test("private codes are unique and only match the guest who supplies the code", async () => {
  const firstHost = await connectClient();
  const secondHost = await connectClient();
  const firstRoom = await createPrivateRoom(firstHost);
  const secondRoom = await createPrivateRoom(secondHost);

  assert.match(firstRoom.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.match(secondRoom.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(firstRoom.code, secondRoom.code);

  const randomUser = await connectClient();
  const waiting = waitForEvent(randomUser, "waiting");
  randomUser.emit("join");
  await waiting;

  const hostMatched = waitForEvent(firstHost, "matched");
  const guest = await connectClient();
  const guestMatched = waitForEvent(guest, "matched");
  guest.emit("join-private-room", { code: firstRoom.code.toLowerCase() });

  const [hostMatch, guestMatch] = await Promise.all([hostMatched, guestMatched]);
  assert.equal(hostMatch.peerId, guest.id);
  assert.equal(guestMatch.peerId, firstHost.id);
  assert.equal(randomUser.connected, true);
});

test("invalid private codes return a clear error", async () => {
  const guest = await connectClient();
  const error = waitForEvent(guest, "private-room-error");
  guest.emit("join-private-room", { code: "OOOOOO" });

  assert.match((await error).message, /valid 6-character room code/i);
});

test("private chats do not return either participant to random matchmaking when ended", async () => {
  const host = await connectClient();
  const { code } = await createPrivateRoom(host);
  const guest = await connectClient();
  const hostMatched = waitForEvent(host, "matched");
  const guestMatched = waitForEvent(guest, "matched");
  guest.emit("join-private-room", { code });
  await Promise.all([hostMatched, guestMatched]);

  const ended = waitForEvent(host, "peer-disconnected");
  guest.disconnect();
  assert.equal((await ended).reason, "private-ended");

  const randomUser = await connectClient();
  const waiting = waitForEvent(randomUser, "waiting");
  randomUser.emit("join");
  await waiting;
});
