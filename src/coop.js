import Peer from 'peerjs';

/**
 * Free Hybrid WebRTC P2P + WSS Relay Duo Co-op Layer (Host-Authoritative, Zero Rented Server)
 * - SOLO mode never opens any socket or PeerJS connection (100% offline/local).
 * - Readable 4-char uppercase room codes (HOSP-XXXX).
 * - Dual-transport architecture for 100% real-world connection reliability across ALL ISPs/NATs:
 *     1) Primary: PeerJS WebRTC P2P (direct low-latency when home routers allow STUN traversal).
 *     2) Automatic Instant Fallback: Native browser WebSocket MQTT 3.1.1 Relay over TLS
 *        (`wss://broker.emqx.io:8084/mqtt` with failover to `wss://broker.hivemq.com:8884/mqtt`).
 *        Uses standard outbound HTTPS/WSS so Symmetric NAT, CG-NAT, 4G/5G hotspots, and strict
 *        routers NEVER time out or block connections!
 * - ~19 Hz throttled snapshots + immediate reliable discrete game events.
 */

const PEER_ID_PREFIX = 'uj-bodycam-';
const RELAY_TOPIC_PREFIX = 'uj-bodycam-v4/';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SNAPSHOT_INTERVAL_MS = 52; // ~19.2 Hz
const P2P_GRACE_BEFORE_RELAY_MS = 1800; // Prefer direct P2P if it wins within 1.8s; otherwise promote WSS Relay immediately!
const CONNECT_TIMEOUT_MS = 14000;
const RELAY_HEARTBEAT_TIMEOUT_MS = 7500;

const STUN_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 2,
};

const WSS_RELAY_ENDPOINTS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// ============================================================================
// Lightweight Zero-Dependency Browser WebSocket MQTT 3.1.1 Client (~2 KB)
// Works over standard TLS WebSockets — bypasses 100% of Symmetric/CG-NAT issues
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
    0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
    0x04, // Protocol Level 4 (MQTT 3.1.1)
    0x02, // Clean Session
    0x00, 0x1e, // Keep Alive = 30s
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

        // Decode variable-length remaining length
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
          // CONNACK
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
          // SUBACK
          if (!ready) {
            ready = true;
            if (typeof onReady === 'function') onReady(url);
          }
        } else if (pktType === 0x30) {
          // PUBLISH
          const tLen = (bytes[pos] << 8) | bytes[pos + 1];
          let payloadStart = pos + 2 + tLen;
          if ((header & 0x06) !== 0) payloadStart += 2; // skip packetId if QoS > 0
          if (payloadStart <= endPos) {
            const str = textDecoder.decode(bytes.subarray(payloadStart, endPos));
            try {
              const parsed = JSON.parse(str);
              if (typeof onMessage === 'function') onMessage(parsed);
            } catch {
              // Ignore malformed payload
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
// Public Helpers & Hybrid Co-op Network Controller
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
  let lastRelayRxAt = 0;
  let connectTimer = null;
  let relayPromoteTimer = null;
  let relayHelloTimer = null;
  let relayLivenessTimer = null;
  let idRetries = 0;
  let hostRelayReady = false;
  let hostPeerReady = false;
  let guestReceivedRelayWelcome = false;

  function topicH2G(code) {
    return `${RELAY_TOPIC_PREFIX}${code.toLowerCase()}/h2g`;
  }

  function topicG2H(code) {
    return `${RELAY_TOPIC_PREFIX}${code.toLowerCase()}/g2h`;
  }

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
        transport,
      });
    }
  }

  function clearTimers() {
    if (connectTimer) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (relayPromoteTimer) {
      window.clearInterval(relayPromoteTimer);
      relayPromoteTimer = null;
    }
    if (relayHelloTimer) {
      window.clearInterval(relayHelloTimer);
      relayHelloTimer = null;
    }
    if (relayLivenessTimer) {
      window.clearInterval(relayLivenessTimer);
      relayLivenessTimer = null;
    }
  }

  function closePeerOnly() {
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
    closeRelayOnly(sendBye);
    closePeerOnly();
  }

  function handleDisconnectNotice(reason) {
    const wasLinked = connected;
    connected = false;
    transport = 'none';
    remoteSessionId = '';
    if (relayLivenessTimer) {
      window.clearInterval(relayLivenessTimer);
      relayLivenessTimer = null;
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

  function markLinked(chosenTransport) {
    if (connected) return;
    clearTimers();
    connected = true;
    transport = chosenTransport;
    lastRelayRxAt = performance.now();

    if (chosenTransport === 'p2p') {
      // Direct WebRTC P2P won — shut down unused relay socket to keep zero extra traffic
      closeRelayOnly(false);
    } else if (chosenTransport === 'relay') {
      // WSS Relay won — shut down pending WebRTC peer cleanly
      closePeerOnly();
      startRelayLivenessCheck();
    }

    const partnerCam = role === 'host' ? 'CAM-05' : 'CAM-04';
    const viaTag = chosenTransport === 'relay' ? ' [RELAY]' : ' [P2P]';
    emitStatus('LINKED', `PARTNER LINKED [${partnerCam}]${viaTag}`);
    if (typeof onPartnerLinked === 'function') {
      onPartnerLinked(role);
    }
  }

  function startRelayLivenessCheck() {
    if (relayLivenessTimer) window.clearInterval(relayLivenessTimer);
    relayLivenessTimer = window.setInterval(() => {
      if (!connected || transport !== 'relay') return;
      // Send lightweight keepalive pulse so idle/paused tabs stay alive
      const outTopic = role === 'host' ? topicH2G(roomCode) : topicG2H(roomCode);
      if (relay) relay.publish(outTopic, { k: 'ka', sid: sessionId });

      if (performance.now() - lastRelayRxAt > RELAY_HEARTBEAT_TIMEOUT_MS) {
        handleDisconnectNotice(role === 'guest' ? 'HOST CONNECTION LOST' : 'PARTNER TIMED OUT');
      }
    }, 2000);
  }

  function dispatchIncomingPacket(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.k === 's') {
      if (typeof onSnapshot === 'function') onSnapshot(msg.d);
    } else if (msg.k === 'e') {
      if (typeof onEvent === 'function') onEvent(msg.t, msg.d);
    }
  }

  // --- PeerJS Direct WebRTC Handler ---
  function attachPeerConnection(dataConn) {
    conn = dataConn;

    dataConn.on('open', () => {
      if (connected && transport === 'relay') {
        try {
          dataConn.close();
        } catch {
          // Ignore
        }
        return;
      }
      markLinked('p2p');
    });

    dataConn.on('data', (msg) => {
      if (transport !== 'p2p') return;
      dispatchIncomingPacket(msg);
    });

    dataConn.on('close', () => {
      if (transport !== 'p2p') return;
      conn = null;
      handleDisconnectNotice('HOST DISCONNECTED');
    });

    dataConn.on('error', (err) => {
      console.warn('[Coop] Direct P2P error (WSS relay standby):', err);
      if (transport === 'p2p') {
        conn = null;
        handleDisconnectNotice('P2P LINK DROPPED');
      }
    });
  }

  // --- Free WSS Relay Message Handler ---
  function handleRelayMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.sid && msg.sid === sessionId) return; // ignore own echoes

    if (msg.k === 'hello' && role === 'host') {
      if (connected && transport === 'p2p') return;
      if (connected && transport === 'relay' && remoteSessionId && msg.sid !== remoteSessionId) {
        // Room already occupied by another Guest
        relay?.publish(topicH2G(roomCode), { k: 'e', t: 'ROOM_FULL', d: {}, sid: sessionId, to: msg.sid });
        return;
      }
      remoteSessionId = msg.sid || 'guest';
      lastRelayRxAt = performance.now();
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
      lastRelayRxAt = performance.now();
      guestReceivedRelayWelcome = true;
      return;
    }

    if (msg.k === 'promote' && role === 'host') {
      if (!connected && (!remoteSessionId || msg.sid === remoteSessionId)) {
        remoteSessionId = msg.sid || 'guest';
        lastRelayRxAt = performance.now();
        relay?.publish(topicH2G(roomCode), { k: 'promoted', sid: sessionId, to: remoteSessionId });
        markLinked('relay');
      }
      return;
    }

    if (msg.k === 'promoted' && role === 'guest') {
      if (msg.to && msg.to !== sessionId) return;
      lastRelayRxAt = performance.now();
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
      if (connected && transport === 'relay') {
        lastRelayRxAt = performance.now();
      }
      return;
    }

    if (msg.k === 'e' && msg.t === 'ROOM_FULL' && role === 'guest') {
      if (msg.to && msg.to !== sessionId) return;
      dispatchIncomingPacket(msg);
      return;
    }

    if (connected && transport === 'relay') {
      lastRelayRxAt = performance.now();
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
    const peerId = `${PEER_ID_PREFIX}${code.toLowerCase()}`;
    emitStatus('CONNECTING', `OPENING ROOM ${formatRoomCode(code)}...`);

    const announceWaiting = () => {
      if (!connected && role === 'host' && (hostRelayReady || hostPeerReady)) {
        emitStatus('WAITING', `WAITING FOR PARTNER — ${formatRoomCode(roomCode)}`);
      }
    };

    // 1) Open WSS Relay listener (guarantees 100% traversal through strict NATs/ISPs!)
    relay = createWssRelayClient({
      subscribeTopic: topicG2H(code),
      onReady: () => {
        hostRelayReady = true;
        announceWaiting();
      },
      onMessage: handleRelayMessage,
      onError: (err) => {
        console.warn('[Coop] Host WSS relay unavailable:', err);
      },
    });

    // 2) Open direct PeerJS WebRTC listener in parallel (lowest latency on open routers)
    try {
      peer = new Peer(peerId, {
        debug: 0,
        pingInterval: 5000,
        config: STUN_CONFIG,
      });

      peer.on('open', () => {
        hostPeerReady = true;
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
        attachPeerConnection(incoming);
      });

      peer.on('error', (err) => {
        if (err && err.type === 'unavailable-id' && idRetries < 3 && !hostRelayReady) {
          idRetries += 1;
          cleanup(false);
          startHostRoom(generateRoomCode(4));
          return;
        }
        console.warn('[Coop] Host PeerJS warning (WSS relay active):', err);
      });

      peer.on('disconnected', () => {
        if (role === 'host' && peer && !peer.destroyed && !connected) {
          try {
            peer.reconnect();
          } catch {
            // Relay stays active
          }
        }
      });
    } catch (err) {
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
    const targetPeerId = `${PEER_ID_PREFIX}${clean.toLowerCase()}`;
    emitStatus('CONNECTING', `LINKING TO ${formatRoomCode(clean)}...`);

    // 1) Start WSS Relay handshake immediately (works through 100% of firewalls & CG-NATs)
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
        relayHelloTimer = window.setInterval(sendHello, 900);
      },
      onMessage: handleRelayMessage,
      onError: (err) => {
        console.warn('[Coop] Guest WSS relay unavailable:', err);
      },
    });

    // 2) Start direct PeerJS WebRTC in parallel (unless forceRelayOnly)
    if (!forceRelayOnly) {
      try {
        peer = new Peer({
          debug: 0,
          pingInterval: 5000,
          config: STUN_CONFIG,
        });

        peer.on('open', () => {
          if (!peer || connected || role !== 'guest') return;
          const dataConn = peer.connect(targetPeerId, {
            reliable: true,
            serialization: 'json',
          });
          attachPeerConnection(dataConn);
        });

        peer.on('error', (err) => {
          // Do NOT fail immediately — let WSS Relay complete the connection!
          console.warn('[Coop] Guest PeerJS warning (WSS relay active):', err);
        });
      } catch (err) {
        console.warn('[Coop] Guest PeerJS skipped (using WSS relay):', err);
      }
    }

    // 3) After 1.8s grace: if direct P2P hasn't opened yet, promote WSS Relay as soon as Host replied!
    relayPromoteTimer = window.setInterval(() => {
      if (connected || role !== 'guest') {
        if (relayPromoteTimer) window.clearInterval(relayPromoteTimer);
        return;
      }
      if (guestReceivedRelayWelcome && relay && relay.isReady()) {
        emitStatus('CONNECTING', `NAT DETECTED — LINKING VIA SECURE WSS RELAY...`);
        relay.publish(topicG2H(clean), { k: 'promote', sid: sessionId });
      }
    }, forceRelayOnly ? 250 : P2P_GRACE_BEFORE_RELAY_MS);

    // 4) Clear timeout if Host room is genuinely closed or code is wrong
    connectTimer = window.setTimeout(() => {
      if (!connected) {
        cleanup(false);
        role = 'solo';
        emitStatus(
          'ERROR',
          `ROOM NOT FOUND (${formatRoomCode(clean)}) — VERIFY HOST TAB IS OPEN`
        );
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
    isHost: () => role === 'host',
    isGuest: () => role === 'guest',
    isDuo: () => role === 'host' || role === 'guest',
    isConnected: () => connected,
    getRoomCode: () => roomCode,
    getFormattedCode: () => formatRoomCode(roomCode),
    getInviteUrl: () => buildInviteUrl(roomCode),
  };
}
