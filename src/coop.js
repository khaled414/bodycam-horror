import Peer from 'peerjs';

/**
 * Free PeerJS WebRTC P2P Duo Co-op Layer (Host-Authoritative, Zero Rented Server)
 * - SOLO mode never instantiates PeerJS (100% offline/local).
 * - Readable 4-char uppercase room codes (HOSP-XXXX -> PeerJS ID `uj-bodycam-xxxx`).
 * - Public STUN + Free OpenRelay TURN servers (UDP/TCP/TLS on ports 80 & 443) to traverse
 *   strict/symmetric CG-NAT routers, mobile hotspots, and ISP firewalls.
 * - Automatic TURN-relay fallback retry if direct P2P ICE fails or stalls.
 * - ~18-20 Hz throttled state snapshots + immediate reliable discrete game events.
 */

const PEER_ID_PREFIX = 'uj-bodycam-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits ambiguous 0/O/1/I
const SNAPSHOT_INTERVAL_MS = 52; // ~19.2 Hz
const DIRECT_STALL_FALLBACK_MS = 10000; // Auto-switch to forced TURN relay if direct stalls > 10s
const CONNECT_TIMEOUT_MS = 26000;

const ICE_SERVERS = [
  // Fast global STUN servers for direct P2P when NAT allows
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:openrelay.metered.ca:80' },
  // Free public OpenRelay TURN servers (UDP + TCP + TLS on 80/443) for strict/symmetric NATs
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:80?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turns:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

function buildRtcConfig(forceRelay = false) {
  return {
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 4,
    iceTransportPolicy: forceRelay ? 'relay' : 'all',
  };
}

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
  let relayFallbackTimer = null;
  let idRetries = 0;
  let usedRelayFallback = false;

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

  function clearTimers() {
    if (connectTimer) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (relayFallbackTimer) {
      window.clearTimeout(relayFallbackTimer);
      relayFallbackTimer = null;
    }
  }

  function cleanup() {
    clearTimers();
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

  function monitorIceState(dataConn, targetPeerId) {
    const pc = dataConn.peerConnection;
    if (!pc) return;

    pc.addEventListener('iceconnectionstatechange', () => {
      if (connected || !conn || conn !== dataConn) return;
      const ice = pc.iceConnectionState;
      if (ice === 'checking') {
        emitStatus(
          'CONNECTING',
          usedRelayFallback
            ? `RELAYING THROUGH TURN 443 (${formatRoomCode(roomCode)})...`
            : `NEGOTIATING P2P / TURN (${formatRoomCode(roomCode)})...`
        );
      } else if (ice === 'failed' && role === 'guest' && !usedRelayFallback) {
        triggerGuestRelayRetry(targetPeerId);
      }
    });
  }

  function triggerGuestRelayRetry(targetPeerId) {
    if (connected || role !== 'guest' || usedRelayFallback) return;
    usedRelayFallback = true;
    if (relayFallbackTimer) {
      window.clearTimeout(relayFallbackTimer);
      relayFallbackTimer = null;
    }

    emitStatus('CONNECTING', `DIRECT P2P BLOCKED — RETRYING VIA TURN RELAY...`);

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

    try {
      peer = new Peer({
        debug: 0,
        pingInterval: 5000,
        config: buildRtcConfig(true), // Force TURN relay (TCP/TLS 443)
      });
    } catch {
      emitStatus('ERROR', 'WEBRTC RELAY INIT FAILED');
      return;
    }

    peer.on('open', () => {
      if (!peer || connected) return;
      const relayConn = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
      });
      attachConnection(relayConn, targetPeerId);
    });

    peer.on('error', (err) => {
      clearTimers();
      console.warn('[Coop] Relay retry error:', err);
      cleanup();
      role = 'solo';
      emitStatus('ERROR', describePeerError(err));
    });
  }

  function attachConnection(dataConn, targetPeerId = '') {
    conn = dataConn;

    if (role === 'guest') {
      // PeerJS creates peerConnection synchronously or shortly after connect()
      monitorIceState(dataConn, targetPeerId);
      window.setTimeout(() => {
        if (!connected && conn === dataConn) monitorIceState(dataConn, targetPeerId);
      }, 250);
    }

    dataConn.on('open', () => {
      clearTimers();
      connected = true;
      const partnerCam = role === 'host' ? 'CAM-05' : 'CAM-04';
      const viaTag = usedRelayFallback ? ' [TURN]' : '';
      emitStatus('LINKED', `PARTNER LINKED [${partnerCam}]${viaTag}`);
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
      if (role === 'guest' && wasLinked) {
        emitStatus('DISCONNECTED', 'HOST DISCONNECTED');
      } else if (role === 'host') {
        emitStatus('WAITING', `PARTNER LEFT — WAITING [${formatRoomCode(roomCode)}]`);
      }
      if (wasLinked && typeof onPartnerLeft === 'function') {
        onPartnerLeft(role);
      }
    });

    dataConn.on('error', (err) => {
      console.warn('[Coop] DataConnection error:', err);
      if (role === 'guest' && !connected && !usedRelayFallback && targetPeerId) {
        triggerGuestRelayRetry(targetPeerId);
        return;
      }
      clearTimers();
      connected = false;
      emitStatus('ERROR', 'P2P LINK ERROR — CHECK NETWORK / TRY SWITCHING HOST');
    });
  }

  function hostRoom(customCode = '') {
    cleanup();
    role = 'host';
    idRetries = 0;
    usedRelayFallback = false;
    startHostPeer(sanitizeRoomCode(customCode) || generateRoomCode(4));
  }

  function startHostPeer(code) {
    roomCode = code;
    const peerId = `${PEER_ID_PREFIX}${code.toLowerCase()}`;
    emitStatus('CONNECTING', `OPENING ROOM ${formatRoomCode(code)}...`);

    try {
      peer = new Peer(peerId, {
        debug: 0,
        pingInterval: 5000,
        config: buildRtcConfig(false),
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
      emitStatus('CONNECTING', `PARTNER JOINING — NEGOTIATING LINK...`);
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
      // Keep Host room alive across brief Wi-Fi/signaling blips while waiting for partner
      if (role === 'host' && peer && !peer.destroyed) {
        try {
          peer.reconnect();
        } catch {
          if (!connected) {
            emitStatus('DISCONNECTED', 'SIGNALING DISCONNECTED — RETRY HOST');
          }
        }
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
    usedRelayFallback = false;
    const targetPeerId = `${PEER_ID_PREFIX}${clean.toLowerCase()}`;
    emitStatus('CONNECTING', `CONNECTING SIGNALING FOR ${formatRoomCode(clean)}...`);

    try {
      peer = new Peer({
        debug: 0,
        pingInterval: 5000,
        config: buildRtcConfig(false),
      });
    } catch (err) {
      console.warn('[Coop] Guest Peer init failed:', err);
      emitStatus('ERROR', 'WEBRTC UNAVAILABLE IN THIS BROWSER');
      return false;
    }

    // If direct/auto ICE stalls past 10s, automatically retry forcing TURN 443 relay
    relayFallbackTimer = window.setTimeout(() => {
      if (!connected && role === 'guest' && !usedRelayFallback) {
        triggerGuestRelayRetry(targetPeerId);
      }
    }, DIRECT_STALL_FALLBACK_MS);

    connectTimer = window.setTimeout(() => {
      if (!connected) {
        cleanup();
        role = 'solo';
        emitStatus(
          'ERROR',
          `TIMED OUT (${formatRoomCode(clean)}) — VERIFY HOST TAB IS OPEN OR SWAP HOST/GUEST`
        );
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (!peer || connected) return;
      emitStatus('CONNECTING', `FOUND SIGNALING — LINKING TO ${formatRoomCode(clean)}...`);
      const dataConn = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
      });
      attachConnection(dataConn, targetPeerId);
    });

    peer.on('error', (err) => {
      clearTimers();
      console.warn('[Coop] Guest Peer error:', err);
      if (err && err.type === 'peer-unavailable') {
        cleanup();
        role = 'solo';
        emitStatus('ERROR', `ROOM NOT FOUND (${formatRoomCode(clean)}) — CHECK HOST CODE`);
        return;
      }
      cleanup();
      role = 'solo';
      emitStatus('ERROR', describePeerError(err));
    });

    return true;
  }

  function describePeerError(err) {
    const type = err?.type || '';
    if (type === 'peer-unavailable') return 'ROOM NOT FOUND — CHECK HOST CODE';
    if (type === 'network' || type === 'server-error' || type === 'socket-error') {
      return 'SIGNALING SERVER UNREACHABLE — CHECK INTERNET';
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
    usedRelayFallback = false;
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
