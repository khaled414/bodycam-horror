import Peer from 'peerjs';

/**
 * Cross-Network Duo Co-op Networking Layer (PeerJS WebRTC P2P + Custom localStorage TURN + Free WSS Relay)
 * - SOLO mode never opens any socket or PeerJS connection (100% offline/local).
 * - Accepts `XXXX` or `HOSP-XXXX` (auto-trimmed/uppercased) and `?room=` invite links.
 * - Strict `conn.open` + explicit `HELLO` / `ACK` handshake before `onPartnerLinked` or snapshots.
 * - ~3s keepalive ping on BOTH P2P and WSS Relay to prevent NAT idle timeouts.
 * - Optional local-only TURN relay settings persisted strictly in browser `localStorage` (public-repo safe).
 * - Live ICE & Signaling Diagnostics (`SIGNALING`, `ICE`, `RTCPeerConnection.getStats()` candidate type
 *   `host / srflx / relay`, exact PeerJS error type, and ad-blocker/firewall detection).
 * - Automatic instant failover to free TLS WebSocket MQTT Relay (`wss://broker.emqx.io:8084/mqtt` /
 *   `wss://broker.hivemq.com:8884/mqtt`) if direct P2P stalls on strict/symmetric CG-NAT networks.
 */

const PEER_ID_PREFIX = 'uj-bodycam-';
const RELAY_TOPIC_PREFIX = 'uj-bodycam-v4/';
const TURN_STORAGE_KEY = 'bodycam_turn_config_v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SNAPSHOT_INTERVAL_MS = 52; // ~19.2 Hz
const KEEPALIVE_INTERVAL_MS = 3000; // 3s keepalive prevents NAT timeouts
const P2P_GRACE_BEFORE_RELAY_MS = 2200;
const SIGNALING_BLOCK_WARN_MS = 4500;
const CONNECT_TIMEOUT_MS = 16000;
const RELAY_HEARTBEAT_TIMEOUT_MS = 9500;

const BASE_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const WSS_RELAY_ENDPOINTS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// --- Public-Repo-Safe localStorage TURN Config Helpers ---
export function getTurnConfig() {
  try {
    const raw = window.localStorage.getItem(TURN_STORAGE_KEY);
    if (!raw) return { url: '', username: '', credential: '' };
    const parsed = JSON.parse(raw);
    return {
      url: typeof parsed.url === 'string' ? parsed.url.trim() : '',
      username: typeof parsed.username === 'string' ? parsed.username.trim() : '',
      credential: typeof parsed.credential === 'string' ? parsed.credential.trim() : '',
    };
  } catch {
    return { url: '', username: '', credential: '' };
  }
}

export function saveTurnConfig({ url = '', username = '', credential = '' } = {}) {
  const clean = {
    url: String(url).trim(),
    username: String(username).trim(),
    credential: String(credential).trim(),
  };
  try {
    if (!clean.url) {
      window.localStorage.removeItem(TURN_STORAGE_KEY);
    } else {
      window.localStorage.setItem(TURN_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota/privacy restrictions
  }
  return clean;
}

export function clearTurnConfig() {
  try {
    window.localStorage.removeItem(TURN_STORAGE_KEY);
  } catch {
    // Ignore
  }
  return { url: '', username: '', credential: '' };
}

function buildPeerRtcConfig() {
  const iceServers = BASE_STUN_SERVERS.map((s) => ({ ...s }));
  const turn = getTurnConfig();
  if (turn.url) {
    const entry = { urls: turn.url };
    if (turn.username) entry.username = turn.username;
    if (turn.credential) entry.credential = turn.credential;
    iceServers.push(entry);
  }
  return {
    iceServers,
    iceCandidatePoolSize: 4,
    iceTransportPolicy: 'all',
  };
}

// ============================================================================
// Zero-Dependency Native Browser WebSocket MQTT 3.1.1 Relay Client (~2 KB)
// ============================================================================

function encodeVarInt(num) {
  const bytes = [];
  let x = num;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 128;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function encodeMqttStr(str) {
  const utf8 = textEncoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function buildMqttPacket(headerByte, bodyParts) {
  let bodyLen = 0;
  for (let i = 0; i < bodyParts.length; i++) bodyLen += bodyParts[i].length;
  const remLen = encodeVarInt(bodyLen);
  const packet = new Uint8Array(1 + remLen.length + bodyLen);
  packet[0] = headerByte;
  for (let i = 0; i < remLen.length; i++) packet[1 + i] = remLen[i];
  let offset = 1 + remLen.length;
  for (let i = 0; i < bodyParts.length; i++) {
    packet.set(bodyParts[i], offset);
    offset += bodyParts[i].length;
  }
  return packet;
}

function buildConnectPacket(clientId) {
  const fixedVarHeader = new Uint8Array([
    0x00, 0x04, 0x4d, 0x51, 0x54, 0x54,
    0x04,
    0x02,
    0x00, 0x1e,
  ]);
  return buildMqttPacket(0x10, [fixedVarHeader, encodeMqttStr(clientId)]);
}

function buildSubscribePacket(packetId, topic) {
  const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const qos = new Uint8Array([0x00]);
  return buildMqttPacket(0x82, [pid, encodeMqttStr(topic), qos]);
}

function buildPublishPacket(topic, jsonStr) {
  return buildMqttPacket(0x30, [encodeMqttStr(topic), textEncoder.encode(jsonStr)]);
}

const PINGREQ_PACKET = new Uint8Array([0xc0, 0x00]);

function createWssRelayClient({ subscribeTopic, onReady, onMessage, onError }) {
  let ws = null;
  let closed = false;
  let ready = false;
  let endpointIdx = 0;
  let pingTimer = null;

  function clearPing() {
    if (pingTimer) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function tryConnect() {
    if (closed) return;
    if (endpointIdx >= WSS_RELAY_ENDPOINTS.length) {
      if (typeof onError === 'function') onError('WSS relay endpoints unreachable');
      return;
    }

    const url = WSS_RELAY_ENDPOINTS[endpointIdx];
    try {
      ws = new WebSocket(url, 'mqtt');
      ws.binaryType = 'arraybuffer';
    } catch {
      endpointIdx += 1;
      tryConnect();
      return;
    }

    const openTimeout = window.setTimeout(() => {
      if (!ready && !closed) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
        endpointIdx += 1;
        tryConnect();
      }
    }, 4500);

    ws.onopen = () => {
      if (closed) return;
      const cid = `ujb_${Math.random().toString(36).slice(2, 10)}`;
      ws.send(buildConnectPacket(cid));
    };

    ws.onmessage = (evt) => {
      if (closed || !(evt.data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(evt.data);
      let pos = 0;

      while (pos < bytes.length) {
        const header = bytes[pos++];
        const pktType = header & 0xf0;

        let multiplier = 1;
        let remLen = 0;
        let encodedByte = 0;
        do {
          if (pos >= bytes.length) return;
          encodedByte = bytes[pos++];
          remLen += (encodedByte & 127) * multiplier;
          multiplier *= 128;
        } while ((encodedByte & 128) !== 0);

        const endPos = pos + remLen;
        if (endPos > bytes.length) return;

        if (pktType === 0x20) {
          if (bytes[pos + 1] === 0x00) {
            window.clearTimeout(openTimeout);
            ws.send(buildSubscribePacket(1, subscribeTopic));
            clearPing();
            pingTimer = window.setInterval(() => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(PINGREQ_PACKET);
              }
            }, 18000);
          }
        } else if (pktType === 0x90) {
          if (!ready) {
            ready = true;
            if (typeof onReady === 'function') onReady(url);
          }
        } else if (pktType === 0x30) {
          const tLen = (bytes[pos] << 8) | bytes[pos + 1];
          let payloadStart = pos + 2 + tLen;
          if ((header & 0x06) !== 0) payloadStart += 2;
          if (payloadStart <= endPos) {
            const str = textDecoder.decode(bytes.subarray(payloadStart, endPos));
            try {
              const parsed = JSON.parse(str);
              if (typeof onMessage === 'function') onMessage(parsed);
            } catch {
              // Ignore
            }
          }
        }

        pos = endPos;
      }
    };

    ws.onerror = () => {
      if (!ready && !closed) {
        window.clearTimeout(openTimeout);
        try {
          ws.close();
        } catch {
          // Ignore
        }
        endpointIdx += 1;
        tryConnect();
      }
    };

    ws.onclose = () => {
      window.clearTimeout(openTimeout);
      clearPing();
    };
  }

  tryConnect();

  return {
    publish(topic, obj) {
      if (closed || !ready || !ws || ws.readyState !== WebSocket.OPEN) return false;
      try {
        ws.send(buildPublishPacket(topic, JSON.stringify(obj)));
        return true;
      } catch {
        return false;
      }
    },
    isReady: () => ready && !closed && ws && ws.readyState === WebSocket.OPEN,
    close() {
      closed = true;
      ready = false;
      clearPing();
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
        ws = null;
      }
    },
  };
}

// ============================================================================
// Room Code Utilities & Main Hybrid Network Controller
// ============================================================================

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
  let transport = 'none'; // 'none' | 'p2p' | 'relay'
  let sessionId = '';
  let remoteSessionId = '';

  let peer = null;
  let conn = null;
  let relay = null;

  let connected = false;
  let lastSnapshotSentAt = 0;
  let lastRxAt = 0;
  let connectTimer = null;
  let signalingGuardTimer = null;
  let relayPromoteTimer = null;
  let relayHelloTimer = null;
  let keepaliveTimer = null;
  let idRetries = 0;
  let hostRelayReady = false;
  let hostPeerReady = false;
  let guestReceivedRelayWelcome = false;
  let p2pHelloSent = false;

  // Live Network Diagnostics State
  const diag = {
    signaling: 'IDLE', // 'IDLE' | 'CONNECTING' | 'OPEN' | 'BLOCKED' | 'ERROR'
    iceState: 'NONE', // 'NONE' | 'NEW' | 'CHECKING' | 'CONNECTED' | 'COMPLETED' | 'FAILED' | 'DISCONNECTED'
    candidateType: '--', // 'host' | 'srflx' | 'prflx' | 'relay' | 'wss-relay'
    peerError: '',
    turnConfigured: Boolean(getTurnConfig().url),
  };

  function topicH2G(code) {
    return `${RELAY_TOPIC_PREFIX}${code.toLowerCase()}/h2g`;
  }

  function topicG2H(code) {
    return `${RELAY_TOPIC_PREFIX}${code.toLowerCase()}/g2h`;
  }

  function formatDiagLine() {
    const turnTag = diag.turnConfigured ? 'TURN: CUSTOM' : 'TURN: NONE';
    const errTag = diag.peerError ? ` | ERR: ${diag.peerError}` : '';
    return `SIG: ${diag.signaling} | ICE: ${diag.iceState} | PATH: ${diag.candidateType} | ${turnTag}${errTag}`;
  }

  function emitStatus(state, message) {
    diag.turnConfigured = Boolean(getTurnConfig().url);
    if (typeof onStatus === 'function') {
      onStatus({
        role,
        state,
        message,
        roomCode,
        formattedCode: formatRoomCode(roomCode),
        inviteUrl: buildInviteUrl(roomCode),
        connected,
        transport,
        diagnostics: { ...diag, summary: formatDiagLine() },
      });
    }
  }

  function clearTimers() {
    if (connectTimer) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (signalingGuardTimer) {
      window.clearTimeout(signalingGuardTimer);
      signalingGuardTimer = null;
    }
    if (relayPromoteTimer) {
      window.clearInterval(relayPromoteTimer);
      relayPromoteTimer = null;
    }
    if (relayHelloTimer) {
      window.clearInterval(relayHelloTimer);
      relayHelloTimer = null;
    }
    if (keepaliveTimer) {
      window.clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  }

  function closePeerOnly() {
    p2pHelloSent = false;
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

  function closeRelayOnly(sendBye = false) {
    if (sendBye && relay && relay.isReady() && roomCode) {
      const outTopic = role === 'host' ? topicH2G(roomCode) : topicG2H(roomCode);
      relay.publish(outTopic, { k: 'bye', sid: sessionId });
    }
    if (relay) {
      relay.close();
      relay = null;
    }
  }

  function cleanup(sendBye = false) {
    clearTimers();
    connected = false;
    transport = 'none';
    remoteSessionId = '';
    hostRelayReady = false;
    hostPeerReady = false;
    guestReceivedRelayWelcome = false;
    diag.signaling = 'IDLE';
    diag.iceState = 'NONE';
    diag.candidateType = '--';
    diag.peerError = '';
    closeRelayOnly(sendBye);
    closePeerOnly();
  }

  function inspectPeerCandidateType(dataConn) {
    const pc = dataConn?.peerConnection;
    if (!pc || typeof pc.getStats !== 'function') return;
    pc.getStats()
      .then((stats) => {
        let activePair = null;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
            activePair = report;
          }
        });
        if (!activePair) return;
        const localCand = stats.get(activePair.localCandidateId);
        const remoteCand = stats.get(activePair.remoteCandidateId);
        const cType =
          localCand?.candidateType === 'relay' || remoteCand?.candidateType === 'relay'
            ? 'relay'
            : localCand?.candidateType || remoteCand?.candidateType || 'host';
        diag.candidateType = cType;
        if (connected && transport === 'p2p') {
          const partnerCam = role === 'host' ? 'CAM-05' : 'CAM-04';
          emitStatus('LINKED', `PARTNER LINKED [${partnerCam}] [P2P:${cType.toUpperCase()}]`);
        }
      })
      .catch(() => {});
  }

  function attachIceMonitor(dataConn) {
    const pc = dataConn?.peerConnection;
    if (!pc || pc.__bodycamIceMonitored) return;
    pc.__bodycamIceMonitored = true;
    diag.iceState = (pc.iceConnectionState || 'NEW').toUpperCase();

    pc.addEventListener('iceconnectionstatechange', () => {
      const next = (pc.iceConnectionState || 'UNKNOWN').toUpperCase();
      diag.iceState = next;
      if (next === 'CONNECTED' || next === 'COMPLETED') {
        inspectPeerCandidateType(dataConn);
      } else if (next === 'FAILED' && !connected) {
        const hint = diag.turnConfigured
          ? 'ICE FAILED — CHECK TURN CREDENTIALS / USING WSS RELAY'
          : 'DIRECT P2P BLOCKED (NEEDS TURN) — FAILING OVER TO WSS RELAY';
        emitStatus('CONNECTING', hint);
      } else if (!connected) {
        emitStatus('CONNECTING', `NEGOTIATING WEBRTC (ICE: ${next})...`);
      }
    });
  }

  function handleDisconnectNotice(reason) {
    const wasLinked = connected;
    connected = false;
    transport = 'none';
    remoteSessionId = '';
    if (keepaliveTimer) {
      window.clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }

    if (role === 'guest') {
      emitStatus('DISCONNECTED', reason || 'HOST DISCONNECTED');
    } else if (role === 'host') {
      emitStatus('WAITING', `PARTNER LEFT — WAITING [${formatRoomCode(roomCode)}]`);
    }
    if (wasLinked && typeof onPartnerLeft === 'function') {
      onPartnerLeft(role);
    }
  }

  function startKeepaliveLoop() {
    if (keepaliveTimer) window.clearInterval(keepaliveTimer);
    keepaliveTimer = window.setInterval(() => {
      if (!connected) return;
      if (transport === 'p2p' && conn && conn.open) {
        try {
          conn.send({ k: 'ka', sid: sessionId });
        } catch {
          // Ignore
        }
      } else if (transport === 'relay' && relay && relay.isReady()) {
        const outTopic = role === 'host' ? topicH2G(roomCode) : topicG2H(roomCode);
        relay.publish(outTopic, { k: 'ka', sid: sessionId });
        if (performance.now() - lastRxAt > RELAY_HEARTBEAT_TIMEOUT_MS) {
          handleDisconnectNotice(role === 'guest' ? 'HOST CONNECTION LOST' : 'PARTNER TIMED OUT');
        }
      }
    }, KEEPALIVE_INTERVAL_MS);
  }

  function markLinked(chosenTransport, dataConn = null) {
    if (connected) return;
    clearTimers();
    connected = true;
    transport = chosenTransport;
    lastRxAt = performance.now();

    if (chosenTransport === 'p2p') {
      closeRelayOnly(false);
      diag.iceState = 'CONNECTED';
      if (dataConn) inspectPeerCandidateType(dataConn);
    } else if (chosenTransport === 'relay') {
      closePeerOnly();
      diag.iceState = 'RELAYED';
      diag.candidateType = 'wss-relay';
    }

    startKeepaliveLoop();
    const partnerCam = role === 'host' ? 'CAM-05' : 'CAM-04';
    const viaTag = chosenTransport === 'relay' ? ' [WSS RELAY]' : ' [P2P]';
    emitStatus('LINKED', `PARTNER LINKED [${partnerCam}]${viaTag}`);
    if (typeof onPartnerLinked === 'function') {
      onPartnerLinked(role);
    }
  }

  function dispatchIncomingPacket(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.k === 's') {
      if (typeof onSnapshot === 'function') onSnapshot(msg.d);
    } else if (msg.k === 'e') {
      if (typeof onEvent === 'function') onEvent(msg.t, msg.d);
    }
  }

  // --- PeerJS Direct WebRTC Handler (Strict conn.open + HELLO/ACK handshake!) ---
  function attachPeerConnection(dataConn) {
    conn = dataConn;
    p2pHelloSent = false;
    attachIceMonitor(dataConn);
    window.setTimeout(() => {
      if (!connected && conn === dataConn) attachIceMonitor(dataConn);
    }, 220);

    dataConn.on('open', () => {
      if (connected && transport === 'relay') {
        try {
          dataConn.close();
        } catch {
          // Ignore
        }
        return;
      }
      attachIceMonitor(dataConn);
      // Explicit HELLO/ACK handshake before declaring linked or sending FULL_SYNC
      if (role === 'guest' && !p2pHelloSent) {
        p2pHelloSent = true;
        try {
          dataConn.send({ k: 'p2p_hello', sid: sessionId });
        } catch {
          // Ignore
        }
      }
    });

    dataConn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.k === 'p2p_hello' && role === 'host') {
        if (connected && transport === 'relay') return;
        remoteSessionId = msg.sid || 'guest';
        try {
          dataConn.send({ k: 'p2p_ack', sid: sessionId });
        } catch {
          // Ignore
        }
        markLinked('p2p', dataConn);
        return;
      }
      if (msg.k === 'p2p_ack' && role === 'guest') {
        if (connected && transport === 'relay') return;
        remoteSessionId = msg.sid || 'host';
        markLinked('p2p', dataConn);
        return;
      }
      if (msg.k === 'ka') {
        lastRxAt = performance.now();
        return;
      }
      if (transport !== 'p2p') return;
      lastRxAt = performance.now();
      dispatchIncomingPacket(msg);
    });

    dataConn.on('close', () => {
      if (transport !== 'p2p') return;
      conn = null;
      handleDisconnectNotice('HOST DISCONNECTED');
    });

    dataConn.on('error', (err) => {
      diag.peerError = err?.type || 'conn-error';
      console.warn('[Coop] Direct P2P error (WSS relay standby):', err);
      if (transport === 'p2p') {
        conn = null;
        handleDisconnectNotice('P2P LINK DROPPED');
      }
    });
  }

  // --- Free WSS Relay Message Handler (Explicit HELLO / WELCOME / PROMOTE / ACK) ---
  function handleRelayMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.sid && msg.sid === sessionId) return;

    if (msg.k === 'hello' && role === 'host') {
      if (connected && transport === 'p2p') return;
      if (connected && transport === 'relay' && remoteSessionId && msg.sid !== remoteSessionId) {
        relay?.publish(topicH2G(roomCode), { k: 'e', t: 'ROOM_FULL', d: {}, sid: sessionId, to: msg.sid });
        return;
      }
      remoteSessionId = msg.sid || 'guest';
      lastRxAt = performance.now();
      relay?.publish(topicH2G(roomCode), { k: 'welcome', sid: sessionId, to: remoteSessionId });
      if (msg.promote && !connected) {
        relay?.publish(topicH2G(roomCode), { k: 'promoted', sid: sessionId, to: remoteSessionId });
        markLinked('relay');
      }
      return;
    }

    if (msg.k === 'welcome' && role === 'guest') {
      if (msg.to && msg.to !== sessionId) return;
      remoteSessionId = msg.sid || 'host';
      lastRxAt = performance.now();
      guestReceivedRelayWelcome = true;
      return;
    }

    if (msg.k === 'promote' && role === 'host') {
      if (!connected && (!remoteSessionId || msg.sid === remoteSessionId)) {
        remoteSessionId = msg.sid || 'guest';
        lastRxAt = performance.now();
        relay?.publish(topicH2G(roomCode), { k: 'promoted', sid: sessionId, to: remoteSessionId });
        markLinked('relay');
      }
      return;
    }

    if (msg.k === 'promoted' && role === 'guest') {
      if (msg.to && msg.to !== sessionId) return;
      lastRxAt = performance.now();
      if (!connected) markLinked('relay');
      return;
    }

    if (msg.k === 'bye') {
      if (connected && transport === 'relay' && (!remoteSessionId || msg.sid === remoteSessionId)) {
        handleDisconnectNotice(role === 'guest' ? 'HOST DISCONNECTED' : 'PARTNER LEFT');
      }
      return;
    }

    if (msg.k === 'ka') {
      if (connected && transport === 'relay') lastRxAt = performance.now();
      return;
    }

    if (msg.k === 'e' && msg.t === 'ROOM_FULL' && role === 'guest') {
      if (msg.to && msg.to !== sessionId) return;
      dispatchIncomingPacket(msg);
      return;
    }

    if (connected && transport === 'relay') {
      lastRxAt = performance.now();
      dispatchIncomingPacket(msg);
    }
  }

  // --- HOST ROOM ---
  function hostRoom(customCode = '') {
    cleanup(true);
    role = 'host';
    idRetries = 0;
    sessionId = `h_${Math.random().toString(36).slice(2, 10)}`;
    startHostRoom(sanitizeRoomCode(customCode) || generateRoomCode(4));
  }

  function startHostRoom(code) {
    roomCode = code;
    hostRelayReady = false;
    hostPeerReady = false;
    diag.signaling = 'CONNECTING';
    diag.iceState = 'NEW';
    diag.candidateType = '--';
    diag.peerError = '';
    const peerId = `${PEER_ID_PREFIX}${code.toLowerCase()}`;
    emitStatus('CONNECTING', `OPENING ROOM ${formatRoomCode(code)}...`);

    const announceWaiting = () => {
      if (!connected && role === 'host' && (hostRelayReady || hostPeerReady)) {
        emitStatus('WAITING', `WAITING FOR PARTNER — ${formatRoomCode(roomCode)}`);
      }
    };

    // Detect if 0.peerjs.com signaling WebSocket is blocked by ad-blocker / DNS filter / firewall
    signalingGuardTimer = window.setTimeout(() => {
      if (!hostPeerReady && role === 'host' && !connected) {
        diag.signaling = hostRelayReady ? 'WSS-ONLY' : 'BLOCKED';
        emitStatus(
          hostRelayReady ? 'WAITING' : 'CONNECTING',
          hostRelayReady
            ? `WAITING (${formatRoomCode(roomCode)}) — PEERJS BLOCKED, WSS RELAY ACTIVE`
            : 'SIGNALING SLOW/BLOCKED (CHECK AD-BLOCKER / FIREWALL)...'
        );
      }
    }, SIGNALING_BLOCK_WARN_MS);

    // 1) Open free WSS Relay listener (traverses 100% of strict NATs/ISPs)
    relay = createWssRelayClient({
      subscribeTopic: topicG2H(code),
      onReady: () => {
        hostRelayReady = true;
        if (diag.signaling !== 'OPEN') diag.signaling = 'WSS-READY';
        announceWaiting();
      },
      onMessage: handleRelayMessage,
      onError: (err) => {
        console.warn('[Coop] Host WSS relay unavailable:', err);
      },
    });

    // 2) Open PeerJS WebRTC listener with STUN + optional localStorage TURN
    try {
      peer = new Peer(peerId, {
        debug: 0,
        pingInterval: 5000,
        config: buildPeerRtcConfig(),
      });

      peer.on('open', () => {
        hostPeerReady = true;
        diag.signaling = 'OPEN';
        if (signalingGuardTimer) {
          window.clearTimeout(signalingGuardTimer);
          signalingGuardTimer = null;
        }
        announceWaiting();
      });

      peer.on('connection', (incoming) => {
        if (connected) {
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
        emitStatus('CONNECTING', 'PARTNER JOINING — NEGOTIATING ICE...');
        attachPeerConnection(incoming);
      });

      peer.on('error', (err) => {
        diag.peerError = err?.type || 'peer-error';
        if (err && err.type === 'unavailable-id' && idRetries < 3 && !hostRelayReady) {
          idRetries += 1;
          cleanup(false);
          startHostRoom(generateRoomCode(4));
          return;
        }
        if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
          diag.signaling = 'BLOCKED';
        }
        console.warn('[Coop] Host PeerJS warning (WSS relay active):', err);
        announceWaiting();
      });

      peer.on('disconnected', () => {
        if (role === 'host' && peer && !peer.destroyed && !connected) {
          try {
            peer.reconnect();
          } catch {
            // WSS relay stays active
          }
        }
      });
    } catch (err) {
      diag.peerError = 'init-failed';
      console.warn('[Coop] PeerJS init skipped (using WSS relay):', err);
    }
  }

  // --- JOIN ROOM ---
  function joinRoom(rawCode, { forceRelayOnly = false } = {}) {
    const clean = sanitizeRoomCode(rawCode);
    if (clean.length < 4) {
      emitStatus('ERROR', 'ENTER A VALID 4–6 CHAR ROOM CODE');
      return false;
    }

    cleanup(true);
    role = 'guest';
    roomCode = clean;
    sessionId = `g_${Math.random().toString(36).slice(2, 10)}`;
    guestReceivedRelayWelcome = false;
    diag.signaling = 'CONNECTING';
    diag.iceState = 'NEW';
    diag.candidateType = '--';
    diag.peerError = '';

    const targetPeerId = `${PEER_ID_PREFIX}${clean.toLowerCase()}`;
    emitStatus('CONNECTING', `SIGNALING ${formatRoomCode(clean)}...`);

    // 1) Start WSS Relay handshake immediately
    relay = createWssRelayClient({
      subscribeTopic: topicH2G(clean),
      onReady: () => {
        if (connected || role !== 'guest') return;
        const sendHello = () => {
          if (connected || role !== 'guest' || !relay) return;
          relay.publish(topicG2H(clean), {
            k: 'hello',
            sid: sessionId,
            promote: forceRelayOnly,
          });
        };
        sendHello();
        relayHelloTimer = window.setInterval(sendHello, 850);
      },
      onMessage: handleRelayMessage,
      onError: (err) => {
        console.warn('[Coop] Guest WSS relay unavailable:', err);
      },
    });

    // 2) Start PeerJS WebRTC (with STUN + optional localStorage TURN) unless forceRelayOnly
    if (!forceRelayOnly) {
      signalingGuardTimer = window.setTimeout(() => {
        if (!connected && role === 'guest' && diag.signaling === 'CONNECTING') {
          diag.signaling = 'BLOCKED';
          emitStatus('CONNECTING', 'PEERJS BLOCKED (AD-BLOCKER/DNS?) — USING WSS RELAY...');
        }
      }, SIGNALING_BLOCK_WARN_MS);

      try {
        peer = new Peer({
          debug: 0,
          pingInterval: 5000,
          config: buildPeerRtcConfig(),
        });

        peer.on('open', () => {
          if (!peer || connected || role !== 'guest') return;
          diag.signaling = 'OPEN';
          if (signalingGuardTimer) {
            window.clearTimeout(signalingGuardTimer);
            signalingGuardTimer = null;
          }
          emitStatus('CONNECTING', `ICE NEGOTIATING ${formatRoomCode(clean)}...`);
          const dataConn = peer.connect(targetPeerId, {
            reliable: true,
            serialization: 'json',
          });
          attachPeerConnection(dataConn);
        });

        peer.on('error', (err) => {
          diag.peerError = err?.type || 'peer-error';
          if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
            diag.signaling = 'BLOCKED';
          }
          console.warn('[Coop] Guest PeerJS warning (WSS relay standby):', err);
        });
      } catch (err) {
        diag.peerError = 'init-failed';
        console.warn('[Coop] Guest PeerJS skipped (using WSS relay):', err);
      }
    }

    // 3) If direct/TURN WebRTC hasn't linked after 2.2s and Host responded on WSS Relay -> promote immediately!
    relayPromoteTimer = window.setInterval(() => {
      if (connected || role !== 'guest') {
        if (relayPromoteTimer) window.clearInterval(relayPromoteTimer);
        return;
      }
      if (guestReceivedRelayWelcome && relay && relay.isReady()) {
        emitStatus('CONNECTING', 'STRICT NAT — LINKING VIA SECURE WSS RELAY...');
        relay.publish(topicG2H(clean), { k: 'promote', sid: sessionId });
      }
    }, forceRelayOnly ? 220 : P2P_GRACE_BEFORE_RELAY_MS);

    // 4) Clear diagnostic timeout if Host tab is closed or unreachable on both transports
    connectTimer = window.setTimeout(() => {
      if (!connected) {
        const turnAdvice = !diag.turnConfigured && diag.iceState === 'FAILED'
          ? ' (STRICT NAT — ADD CUSTOM TURN IN NETWORK SETTINGS)'
          : ' — VERIFY HOST TAB IS OPEN';
        cleanup(false);
        role = 'solo';
        emitStatus('ERROR', `ROOM UNREACHABLE (${formatRoomCode(clean)})${turnAdvice}`);
      }
    }, CONNECT_TIMEOUT_MS);

    return true;
  }

  function leaveRoom() {
    const wasLinked = connected;
    const prevRole = role;
    cleanup(true);
    role = 'solo';
    roomCode = '';
    emitStatus('IDLE', 'SOLO MODE READY');
    if (wasLinked && typeof onPartnerLeft === 'function') {
      onPartnerLeft(prevRole);
    }
  }

  function sendRaw(packet) {
    if (!connected) return false;
    if (transport === 'p2p') {
      if (!conn || !conn.open) return false;
      try {
        conn.send(packet);
        return true;
      } catch {
        return false;
      }
    }
    if (transport === 'relay') {
      if (!relay || !relay.isReady()) return false;
      const outTopic = role === 'host' ? topicH2G(roomCode) : topicG2H(roomCode);
      packet.sid = sessionId;
      return relay.publish(outTopic, packet);
    }
    return false;
  }

  function sendSnapshot(data) {
    if (!connected) return false;
    const now = performance.now();
    if (now - lastSnapshotSentAt < SNAPSHOT_INTERVAL_MS) return false;
    lastSnapshotSentAt = now;
    return sendRaw({ k: 's', d: data });
  }

  function sendEvent(type, data = {}) {
    if (!connected) return false;
    return sendRaw({ k: 'e', t: type, d: data });
  }

  return {
    hostRoom,
    joinRoom,
    leaveRoom,
    sendSnapshot,
    sendEvent,
    getRole: () => role,
    getTransport: () => transport,
    getDiagnostics: () => ({ ...diag, summary: formatDiagLine() }),
    isHost: () => role === 'host',
    isGuest: () => role === 'guest',
    isDuo: () => role === 'host' || role === 'guest',
    isConnected: () => connected,
    getRoomCode: () => roomCode,
    getFormattedCode: () => formatRoomCode(roomCode),
    getInviteUrl: () => buildInviteUrl(roomCode),
  };
}
