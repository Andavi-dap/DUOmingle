# Umingle

Umingle is a one-to-one video chat for people on the same local network. The server serves the web app and pairs connected browsers; video and audio travel peer-to-peer using WebRTC.

## Run

1. Install Node.js 18 or newer.
2. From this folder, run `npm install`.
3. Run `npm start`.
4. Open the LAN URL printed by the server on both computers. They need to be on the same network.

The server listens on `0.0.0.0` and defaults to port `3000`. If you use a firewall, allow inbound connections to that port on your private network.

## Private rooms

Select **Create private room** to generate a unique 6-character code, then share it with the person you want to chat with. Codes are case-insensitive. They can enter the code and select **Join private room**. Private-room users are paired only with someone who has that code; they are not added to random matchmaking while waiting.

## Camera access over a LAN

Browsers only allow camera and microphone access from secure contexts. `localhost` is allowed, but a plain `http://192.168.x.x:3000` address usually is not.

- **HTTPS option:** provide a certificate and private key, then start the server with `TLS_CERT` and `TLS_KEY` set to their file paths. For example, in PowerShell:

  ```powershell
  $env:TLS_CERT = "C:\path\to\certificate.pem"
  $env:TLS_KEY = "C:\path\to\private-key.pem"
  npm start
  ```

  The certificate must be trusted by both browsers and valid for the LAN hostname or IP address. A self-signed certificate that has not been trusted by the clients may still trigger browser warnings or block media access.

- **Chrome development option:** on each computer, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add the exact `http://<server-lan-ip>:3000` origin, enable the flag, relaunch Chrome, then reload Umingle. This weakens browser security for that origin; use it only on a trusted LAN and remove it when finished.

## Notes

- The signaling server uses Socket.IO for matchmaking and relays SDP offers, answers, and ICE candidates. It does not relay media.
- A public STUN server is configured for ICE discovery. Some network setups may still require a TURN server for peers that cannot establish a direct connection.
- The server exposes `GET /health` for a basic availability check.
