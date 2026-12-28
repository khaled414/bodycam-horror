import Peer from 'peerjs';

/**
 * Free PeerJS WebRTC P2P Duo Co-op Layer (Host-Authoritative, Zero Rented Server)
 * - SOLO mode never instantiates PeerJS (100% offline/local).
 * - Readable 4-char uppercase room codes (HOSP-XXXX -> PeerJS ID `uj-bodycam-xxxx`).
 * - Public STUN servers + commented optional TURN relay placeholder for strict NATs.
 * - ~18-20 Hz throttled state snapshots + immediate reliable discrete game events.
 */

const PEER_ID_PREFIX = 'uj-bodycam-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits ambiguous 0/O/1/I
const SNAPSHOT_INTERVAL_MS = 52; // ~19.2 Hz
const CONNECT_TIMEOUT_MS = 12000;

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    // Optional TURN relay placeholder for strict symmetric/campus/mobile NATs:
    // {
    //   urls: 'turn:your-turn-server.example.com:3478',
    //   username: 'your-username',
    //   credential: 'your-password',
    // },
  ],
};

export function generateRoomCode(len = 4) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function sanitizeRoomCode(raw) {
  if (!raw) return '';
  const cleaned = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^HOSP[-_\s]*/, '')
    .replace(/[^A-Z0-9]/g, '');
  return cleaned.slice(0, 6);
}

export function formatRoomCode(shortCode) {
  const clean = sanitizeRoomCode(shortCode);
  return clean ? `HOSP-${clean}` : '';
}

export function buildInviteUrl(shortCode) {
  const clean = sanitizeRoomCode(shortCode);
  const base = `${window.location.origin}${window.location.pathname}`;
  return clean ? `${base}?room=${clean}` : base;
}

export function createCoopNetwork({ onStatus, onSnapshot, onEvent, onPartnerLinked, onPartnerLeft } = {}) {
  let role = 'solo'; // 'solo' | 'host' | 'guest'
  let roomCode = '';
  let peer = null;
  let conn = null;
  let connected = false;
  let lastSnapshotSentAt = 0;
  let connectTimer = null;
  let idRetries = 0;

  function emitStatus(state, message) {
    if (typeof onStatus === 'function') {
      onStatus({
        role,
        state, // 'IDLE' | 'CONNECTING' | 'WAITING' | 'LINKED' | 'ERROR' | 'DISCONNECTED'
        message,
        roomCode,
        formattedCode: formatRoomCode(roomCode),
        inviteUrl: buildInviteUrl(roomCode),
        connected,
      });
    }
  }

  function clearConnectTimer() {
    if (connectTimer) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
  }

  function cleanup() {
    clearConnectTimer();
    connected = false;
    if (conn) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
      conn = null;
    }
    if (peer) {
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      peer = null;
    }
  }

  function attachConnection(dataConn) {
    conn = dataConn;

    dataConn.on('open', () => {
      clearConnectTimer();
      connected = true;
      const partnerCam = role === 'host' ? 'CAM-05' : 'CAM-04';
      emitStatus('LINKED', `PARTNER LINKED [${partnerCam}]`);
      if (typeof onPartnerLinked === 'function') {
        onPartnerLinked(role);
      }
    });

    dataConn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.k === 's') {
        if (typeof onSnapshot === 'function') onSnapshot(msg.d);
      } else if (msg.k === 'e') {
        if (typeof onEvent === 'function') onEvent(msg.t, msg.d);
      }
    });

    dataConn.on('close', () => {
      const wasLinked = connected;
      connected = false;
      conn = null;
      if (role === 'guest') {
        emitStatus('DISCONNECTED', 'HOST DISCONNECTED');
      } else if (role === 'host') {
        emitStatus('WAITING', `PARTNER LEFT — WAITING [${formatRoomCode(roomCode)}]`);
      }
      if (wasLinked && typeof onPartnerLeft === 'function') {
        onPartnerLeft(role);
      }
    });

    dataConn.on('error', (err) => {
      clearConnectTimer();
      console.warn('[Coop] DataConnection error:', err);
      connected = false;
      emitStatus('ERROR', 'P2P LINK ERROR — CHECK NETWORK / NAT');
    });
  }

  function hostRoom(customCode = '') {
    cleanup();
    role = 'host';
    idRetries = 0;
    startHostPeer(sanitizeRoomCode(customCode) || generateRoomCode(4));
  }

  function startHostPeer(code) {
    roomCode = code;
    const peerId = `${PEER_ID_PREFIX}${code.toLowerCase()}`;
    emitStatus('CONNECTING', `OPENING ROOM ${formatRoomCode(code)}...`);

    try {
      peer = new Peer(peerId, {
        debug: 0,
        config: ICE_CONFIG,
      });
    } catch (err) {
      console.warn('[Coop] Peer init failed:', err);
      emitStatus('ERROR', 'WEBRTC UNAVAILABLE IN THIS BROWSER');
      return;
    }

    peer.on('open', () => {
      emitStatus('WAITING', `WAITING FOR PARTNER — ${formatRoomCode(roomCode)}`);
    });

    peer.on('connection', (incoming) => {
      // Strictly 2-player Duo: reject 3rd player cleanly if partner already connected
      if (conn && connected) {
        try {
          incoming.on('open', () => {
            incoming.send({ k: 'e', t: 'ROOM_FULL', d: {} });
            window.setTimeout(() => incoming.close(), 120);
          });
        } catch {
          // Ignore
        }
        return;
      }
      attachConnection(incoming);
    });

    peer.on('error', (err) => {
      if (err && err.type === 'unavailable-id' && idRetries < 3) {
        idRetries += 1;
        cleanup();
        startHostPeer(generateRoomCode(4));
        return;
      }
      console.warn('[Coop] Host Peer error:', err);
      emitStatus('ERROR', describePeerError(err));
    });

    peer.on('disconnected', () => {
      if (role === 'host' && !connected) {
        emitStatus('DISCONNECTED', 'SIGNALING DISCONNECTED — RETRY HOST');
      }
    });
  }

  function joinRoom(rawCode) {
    const clean = sanitizeRoomCode(rawCode);
    if (clean.length < 4) {
      emitStatus('ERROR', 'ENTER A VALID 4–6 CHAR ROOM CODE');
      return false;
    }

    cleanup();
    role = 'guest';
    roomCode = clean;
    const targetPeerId = `${PEER_ID_PREFIX}${clean.toLowerCase()}`;
    emitStatus('CONNECTING', `LINKING TO ${formatRoomCode(clean)}...`);

    try {
      peer = new Peer({
        debug: 0,
        config: ICE_CONFIG,
      });
    } catch (err) {
      console.warn('[Coop] Guest Peer init failed:', err);
      emitStatus('ERROR', 'WEBRTC UNAVAILABLE IN THIS BROWSER');
      return false;
    }

    connectTimer = window.setTimeout(() => {
      if (!connected) {
        cleanup();
        role = 'solo';
        emitStatus('ERROR', 'CONNECTION TIMED OUT (INVALID CODE OR STRICT NAT)');
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (!peer) return;
      const dataConn = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
      });
      attachConnection(dataConn);
    });

    peer.on('error', (err) => {
      clearConnectTimer();
      console.warn('[Coop] Guest Peer error:', err);
      if (err && err.type === 'peer-unavailable') {
        cleanup();
        role = 'solo';
        emitStatus('ERROR', `INVALID OR UNREACHABLE CODE (${formatRoomCode(clean)})`);
        return;
      }
      emitStatus('ERROR', describePeerError(err));
    });

    return true;
  }

  function describePeerError(err) {
    const type = err?.type || '';
    if (type === 'peer-unavailable') return 'INVALID OR UNREACHABLE ROOM CODE';
    if (type === 'network' || type === 'server-error' || type === 'socket-error') {
      return 'SIGNALING SERVER UNREACHABLE — CHECK CONNECTION';
    }
    if (type === 'browser-incompatible') return 'WEBRTC NOT SUPPORTED BY BROWSER';
    return 'NETWORK LINK ERROR — TRY AGAIN';
  }

  function leaveRoom() {
    const wasLinked = connected;
    const prevRole = role;
    cleanup();
    role = 'solo';
    roomCode = '';
    emitStatus('IDLE', 'SOLO MODE READY');
    if (wasLinked && typeof onPartnerLeft === 'function') {
      onPartnerLeft(prevRole);
    }
  }

  function sendSnapshot(data) {
    if (!connected || !conn || !conn.open) return false;
    const now = performance.now();
    if (now - lastSnapshotSentAt < SNAPSHOT_INTERVAL_MS) return false;
    lastSnapshotSentAt = now;
    try {
      conn.send({ k: 's', d: data });
      return true;
    } catch {
      return false;
    }
  }

  function sendEvent(type, data = {}) {
    if (!connected || !conn || !conn.open) return false;
    try {
      conn.send({ k: 'e', t: type, d: data });
      return true;
    } catch {
      return false;
    }
  }

  return {
    hostRoom,
    joinRoom,
    leaveRoom,
    sendSnapshot,
    sendEvent,
    getRole: () => role,
    isHost: () => role === 'host',
    isGuest: () => role === 'guest',
    isDuo: () => role === 'host' || role === 'guest',
    isConnected: () => connected,
    getRoomCode: () => roomCode,
    getFormattedCode: () => formatRoomCode(roomCode),
    getInviteUrl: () => buildInviteUrl(roomCode),
  };
}
