# Project Plan: Umingle (WebRTC LAN Video Chat)

## Objective
Build a 1-on-1 real-time video chat web application using WebRTC and Socket.IO, optimized for local network (LAN) usage between two devices.

## Tech Stack
- **Backend:** Node.js, Express.js, Socket.IO (for WebRTC Signaling).
- **Frontend:** HTML5, CSS3, Vanilla JavaScript.
- **Protocol:** WebRTC (RTCPeerConnection, getUserMedia).

## Development Phases

### Phase 1: Server Setup & Signaling (Node.js)
1. Initialize `package.json` and install dependencies (`express`, `socket.io`).
2. Create `server.js` running on Express.
3. Configure Socket.IO to handle events: `join`, `offer`, `answer`, `ice-candidate`, and `disconnect`.
4. Implement simple matching logic: keep track of waiting users and pair them in separate Socket.IO rooms.
5. **Crucial:** Bind the server to `0.0.0.0` and a specific port (e.g., `3000`) to ensure LAN accessibility.

### Phase 2: Frontend Structure & UI
1. Setup `public/index.html` with two main video elements: `#localVideo` (muted, smaller/PIP) and `#remoteVideo` (main screen).
2. Apply styling based on `design.md`.

### Phase 3: WebRTC Implementation (Client-side)
1. Request camera and microphone access using `navigator.mediaDevices.getUserMedia()`.
2. Display the local stream in `#localVideo`.
3. Initialize `RTCPeerConnection` with basic STUN servers (e.g., Google's public STUN).
4. Map Socket.IO signaling events to WebRTC methods (createOffer, setLocalDescription, setRemoteDescription, addIceCandidate).
5. Attach the incoming remote stream to `#remoteVideo`.

### Phase 4: Network Execution & Testing Protocol
- Since `getUserMedia` requires a Secure Context (HTTPS or localhost), accessing the app via a local IP (e.g., `http://192.168.1.15:3000`) on the second laptop will block camera access by default.
- **Solution to implement/document:** The server should ideally include an option to run with a self-signed certificate (HTTPS), OR users must be instructed to bypass the secure context restriction in Chrome by going to `chrome://flags/#unsafely-treat-insecure-origin-as-secure` and adding the local IP address.