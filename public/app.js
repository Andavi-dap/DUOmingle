// Socket.IO dipakai hanya untuk matchmaking dan pertukaran metadata WebRTC.
const socket = io();
const statusWrap = document.querySelector(".status-wrap");
const statusText = document.getElementById("statusText");
const stage = document.querySelector(".video-stage");
const remoteVideo = document.getElementById("remoteVideo");
const localVideo = document.getElementById("localVideo");
const localPanel = document.getElementById("localPanel");
const localPlaceholder = document.getElementById("localPlaceholder");
const startButton = document.getElementById("startButton");
const chatOptions = document.getElementById("chatOptions");
const createRoomButton = document.getElementById("createRoomButton");
const joinRoomForm = document.getElementById("joinRoomForm");
const roomCodeInput = document.getElementById("roomCodeInput");
const privateRoomInfo = document.getElementById("privateRoomInfo");
const cameraButton = document.getElementById("cameraButton");
const microphoneButton = document.getElementById("microphoneButton");
const nextButton = document.getElementById("nextButton");
const errorMessage = document.getElementById("errorMessage");
const placeholderTitle = document.getElementById("placeholderTitle");
const placeholderText = document.getElementById("placeholderText");

// STUN membantu browser menemukan alamat jaringan agar koneksi media dapat langsung dibuat.
const rtcConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

let localStream = null;
let peerConnection = null;
let currentPeerId = null;
let pendingCandidates = [];
let cameraEnabled = true;
let microphoneEnabled = true;
let chatMode = "random";
let requestedRoomCode = "";

// Perbarui teks dan warna indikator status aplikasi.
function setStatus(message, state = "") {
  statusText.textContent = message;
  statusWrap.classList.remove("is-ready", "is-connected", "is-error");
  if (state) {
    statusWrap.classList.add(`is-${state}`);
  }
}

// Tampilkan pesan kesalahan kepada pengguna dan tandai status sebagai bermasalah.
function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  setStatus("Something needs your attention", "error");
}

// Sembunyikan pesan error yang sudah tidak berlaku.
function clearError() {
  errorMessage.textContent = "";
  errorMessage.hidden = true;
}

// Sinkronkan tampilan tombol kamera/mikrofon dengan status track media.
function updateToggle(button, enabled, label) {
  button.classList.toggle("is-off", !enabled);
  button.setAttribute("aria-pressed", String(enabled));
  button.setAttribute(
    "aria-label",
    enabled
      ? label === "Camera"
        ? "Turn camera off"
        : "Mute microphone"
      : label === "Camera"
        ? "Turn camera on"
        : "Unmute microphone",
  );
}

// Tutup koneksi ke pasangan saat ini dan bersihkan tampilan video jarak jauh.
function closePeerConnection() {
  const connection = peerConnection;
  peerConnection = null;
  currentPeerId = null;
  pendingCandidates = [];

  if (connection) {
    connection.onicecandidate = null;
    connection.ontrack = null;
    connection.onconnectionstatechange = null;
    connection.close();
  }

  remoteVideo.srcObject = null;
  stage.classList.remove("has-remote");
}

// Tambahkan track audio dan video lokal ke koneksi WebRTC yang baru dibuat.
function addLocalTracks(connection) {
  if (!localStream) {
    return;
  }
  for (const track of localStream.getTracks()) {
    connection.addTrack(track, localStream);
  }
}

// Buat koneksi peer-to-peer, kirim ICE ke server signaling, dan tampilkan track pasangan.
function createPeerConnection(peerId) {
  closePeerConnection();
  currentPeerId = peerId;
  const connection = new RTCPeerConnection(rtcConfiguration);
  peerConnection = connection;
  addLocalTracks(connection);

  connection.onicecandidate = (event) => {
    if (event.candidate && currentPeerId === peerId) {
      socket.emit("ice-candidate", { candidate: event.candidate });
    }
  };

  connection.ontrack = (event) => {
    if (currentPeerId !== peerId) {
      return;
    }
    if (event.streams[0]) {
      remoteVideo.srcObject = event.streams[0];
    } else {
      const stream = remoteVideo.srcObject || new MediaStream();
      stream.addTrack(event.track);
      remoteVideo.srcObject = stream;
    }
    stage.classList.add("has-remote");
    setStatus("You’re connected", "connected");
  };

  connection.onconnectionstatechange = () => {
    if (peerConnection !== connection) {
      return;
    }
    if (connection.connectionState === "connected") {
      setStatus("You’re connected", "connected");
    } else if (connection.connectionState === "connecting") {
      setStatus("Matched — connecting…");
    } else if (connection.connectionState === "failed") {
      showError("The direct connection failed. Select Next to try another match.");
    }
  };

  return connection;
}

// Terapkan ICE candidate yang datang lebih awal setelah deskripsi remote sudah tersedia.
async function applyPendingCandidates(connection) {
  const candidates = pendingCandidates;
  pendingCandidates = [];
  for (const candidate of candidates) {
    await connection.addIceCandidate(candidate);
  }
}

// Siapkan koneksi saat server memberi pasangan; pihak initiator membuat SDP offer.
async function handleMatched({ peerId, initiator }) {
  clearError();
  if (!peerId || !localStream) {
    showError("A match arrived before your camera was ready. Select Next to retry.");
    return;
  }

  privateRoomInfo.hidden = true;
  placeholderTitle.textContent = "Someone new is joining";
  placeholderText.textContent = "Your video chat is getting started.";
  setStatus("Matched — connecting…");
  const connection = createPeerConnection(peerId);

  if (initiator) {
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    socket.emit("offer", { description: connection.localDescription });
  }
}

// Saat signaling tersambung kembali, lanjutkan sesuai mode chat yang sebelumnya dipilih.
socket.on("connect", () => {
  clearError();
  if (localStream) {
    setStatus("Rejoining the conversation…");
    if (chatMode === "private-create") {
      socket.emit("create-private-room");
    } else if (chatMode === "private-join") {
      socket.emit("join-private-room", { code: requestedRoomCode });
    } else {
      socket.emit("join");
    }
  } else {
    setStatus("Ready when you are", "ready");
  }
});

// Koneksi signaling yang putus mengakhiri koneksi peer dan menampilkan status reconnect.
socket.on("disconnect", () => {
  closePeerConnection();
  if (localStream) {
    setStatus("Signaling disconnected. Reconnecting…");
  } else {
    setStatus("Reconnecting to Umingle…");
  }
});

// Laporkan bila browser gagal tersambung ke server signaling.
socket.on("connect_error", (error) => {
  showError(`Could not connect to the signaling server: ${error.message}`);
});

// Tampilkan keadaan bahwa pengguna sedang menunggu pasangan acak.
socket.on("waiting", () => {
  clearError();
  placeholderTitle.textContent = "Looking for someone";
  placeholderText.textContent = "Hang tight — we’ll connect you as soon as someone is available.";
  setStatus("Looking for someone…");
});

// Tampilkan kode privat yang dapat dibagikan oleh pemilik room.
socket.on("private-room-created", ({ code }) => {
  clearError();
  privateRoomInfo.hidden = false;
  privateRoomInfo.textContent = `Share this code with your guest: ${code}`;
  placeholderTitle.textContent = "Your private room is ready";
  placeholderText.textContent = "Waiting for someone to join with your room code.";
  setStatus("Private room ready", "ready");
});

// Tampilkan error room privat dan aktifkan kembali kontrol untuk mencoba ulang.
socket.on("private-room-error", ({ message }) => {
  showError(message);
  if (chatMode === "private-join") {
    chatOptions.hidden = false;
    roomCodeInput.disabled = false;
    joinRoomForm.querySelector("button").disabled = false;
    createRoomButton.disabled = false;
  }
});

// Mulai negosiasi WebRTC ketika server berhasil memasangkan dua pengguna.
socket.on("matched", (match) => {
  handleMatched(match).catch((error) => {
    showError(`Could not start the video connection: ${error.message}`);
  });
});

// Terima SDP offer, pasang deskripsi remote, lalu buat dan kirim SDP answer.
socket.on("offer", async ({ description }) => {
  try {
    if (!peerConnection || !currentPeerId) {
      return;
    }
    const connection = peerConnection;
    await connection.setRemoteDescription(description);
    await applyPendingCandidates(connection);
    const answer = await connection.createAnswer();
    await connection.setLocalDescription(answer);
    socket.emit("answer", { description: connection.localDescription });
  } catch (error) {
    showError(`Could not accept the video call: ${error.message}`);
  }
});

// Terima SDP answer agar negosiasi koneksi yang dimulai browser ini dapat selesai.
socket.on("answer", async ({ description }) => {
  try {
    if (peerConnection) {
      await peerConnection.setRemoteDescription(description);
      await applyPendingCandidates(peerConnection);
    }
  } catch (error) {
    showError(`Could not finish connecting the video call: ${error.message}`);
  }
});

// Tambahkan ICE candidate segera atau antrekan sampai SDP remote diterima.
socket.on("ice-candidate", async ({ candidate }) => {
  if (!candidate || !peerConnection) {
    return;
  }
  try {
    if (peerConnection.remoteDescription) {
      await peerConnection.addIceCandidate(candidate);
    } else {
      pendingCandidates.push(candidate);
    }
  } catch (error) {
    showError(`Could not add a network candidate: ${error.message}`);
  }
});

// Tutup tampilan koneksi lama dan jelaskan penyebab pasangan meninggalkan chat.
socket.on("peer-disconnected", ({ reason }) => {
  closePeerConnection();
  privateRoomInfo.hidden = true;
  if (reason === "private-ended") {
    chatMode = "random";
  }
  placeholderTitle.textContent = "Your partner left";
  placeholderText.textContent =
    reason === "private-ended"
      ? "The private chat ended. Select Next to find someone new."
      : reason === "skipped"
      ? "We’re looking for someone new to meet."
      : "Choose Next whenever you’re ready to meet someone else.";
  setStatus(
    reason === "skipped" ? "Looking for someone…" : "Partner disconnected",
    "ready",
  );
});

// Tampilkan kesalahan signaling yang dikirim server.
socket.on("signaling-error", ({ message }) => {
  showError(message);
});

// Minta izin kamera/mikrofon sekali, lalu bergabung secara acak atau membuat/memasuki room privat.
async function startChat(mode, code = "") {
  clearError();
  startButton.disabled = true;
  createRoomButton.disabled = true;
  roomCodeInput.disabled = true;
  joinRoomForm.querySelector("button").disabled = true;
  setStatus("Requesting camera and microphone…");

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Camera access requires a secure context. Open this site over HTTPS, or follow the LAN browser setup in README.md.",
      );
    }

    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      });
      localVideo.srcObject = localStream;
      localPanel.classList.add("has-video");
      localPlaceholder.hidden = true;
      cameraButton.disabled = false;
      microphoneButton.disabled = false;
      nextButton.disabled = false;
      cameraEnabled = true;
      microphoneEnabled = true;
      updateToggle(cameraButton, cameraEnabled, "Camera");
      updateToggle(microphoneButton, microphoneEnabled, "Microphone");
    }

    chatMode = mode;
    startButton.hidden = true;
    chatOptions.hidden = true;
    setStatus(mode === "random" ? "Joining the conversation…" : "Setting up your private room…");
    if (mode === "private-create") {
      socket.emit("create-private-room");
    } else if (mode === "private-join") {
      requestedRoomCode = code;
      socket.emit("join-private-room", { code });
    } else {
      requestedRoomCode = "";
      socket.emit("join");
      placeholderTitle.textContent = "Looking for someone";
      placeholderText.textContent =
        "Hang tight — we’ll connect you as soon as someone is available.";
    }
  } catch (error) {
    startButton.disabled = false;
    createRoomButton.disabled = false;
    roomCodeInput.disabled = false;
    joinRoomForm.querySelector("button").disabled = false;
    const isInsecureContext = !window.isSecureContext;
    const secureContextHelp =
      isInsecureContext && !["localhost", "127.0.0.1"].includes(window.location.hostname)
        ? " This LAN address is not a secure context; use HTTPS or follow the Chrome setup in README.md."
        : "";
    showError(`${error.message}${secureContextHelp}`);
  }
}

// Tombol mulai meminta browser mencari pasangan secara acak.
startButton.addEventListener("click", () => startChat("random"));

// Tombol room privat meminta server membuat kode undangan.
createRoomButton.addEventListener("click", () => startChat("private-create"));

// Form room privat memvalidasi kode lalu meminta server mencari pemilik kode tersebut.
joinRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!joinRoomForm.reportValidity()) {
    return;
  }
  startChat("private-join", code);
});

// Mengaktifkan atau menonaktifkan track video lokal tanpa mengakhiri panggilan.
cameraButton.addEventListener("click", () => {
  if (!localStream) {
    return;
  }
  cameraEnabled = !cameraEnabled;
  for (const track of localStream.getVideoTracks()) {
    track.enabled = cameraEnabled;
  }
  updateToggle(cameraButton, cameraEnabled, "Camera");
});

// Mengaktifkan atau menonaktifkan track audio lokal tanpa mengakhiri panggilan.
microphoneButton.addEventListener("click", () => {
  if (!localStream) {
    return;
  }
  microphoneEnabled = !microphoneEnabled;
  for (const track of localStream.getAudioTracks()) {
    track.enabled = microphoneEnabled;
  }
  updateToggle(microphoneButton, microphoneEnabled, "Microphone");
});

// Tutup panggilan aktif dan minta server memasukkan pengguna ke matchmaking acak lagi.
nextButton.addEventListener("click", () => {
  if (!localStream) {
    return;
  }
  clearError();
  chatMode = "random";
  requestedRoomCode = "";
  closePeerConnection();
  privateRoomInfo.hidden = true;
  placeholderTitle.textContent = "Looking for someone";
  placeholderText.textContent = "Hang tight — we’ll connect you as soon as someone is available.";
  setStatus("Looking for someone…");
  socket.emit("next");
});

const turnSupportButton = document.getElementById("turnSupportButton");
const turnModal = document.getElementById("turnModal");
const saveTurnButton = document.getElementById("saveTurnButton");
const closeTurnButton = document.getElementById("closeTurnButton");
const turnUrlInput = document.getElementById("turnUrl");
const turnUserInput = document.getElementById("turnUser");
const turnPassInput = document.getElementById("turnPass");

turnSupportButton.addEventListener("click", () => {
  turnModal.hidden = false;
});

closeTurnButton.addEventListener("click", () => {
  turnModal.hidden = true;
});

saveTurnButton.addEventListener("click", () => {
  const url = turnUrlInput.value.trim();
  const username = turnUserInput.value.trim();
  const credential = turnPassInput.value.trim();
  if (url) {
    rtcConfiguration.iceServers = [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: url, username, credential }
    ];
  }
  turnModal.hidden = true;
  setStatus("TURN configuration updated");
});

