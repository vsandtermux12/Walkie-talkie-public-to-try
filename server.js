#!/usr/bin/env node
const express = require('express');
const http = require('http');
const WebSocket = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// === IN-MEMORY STATE - NO DATABASE ===
const channels = new Map(); // channelName -> Set of peerIds
const clients = new Map(); // peerId -> { ws, channel }

// === WEBSOCKET SIGNALING ===
wss.on('connection', (ws) => {
    let peerId = null;
    let currentChannel = null;

    ws.on('message', (msg) => {
        const data = JSON.parse(msg);

        if (data.type === 'join') {
            peerId = data.peerId;
            currentChannel = data.channel;

            // Leave old channel
            if (clients.has(peerId)) {
                const old = clients.get(peerId);
                if (channels.has(old.channel)) {
                    channels.get(old.channel).delete(peerId);
                }
            }

            // Join new channel
            clients.set(peerId, { ws, channel: currentChannel });
            if (!channels.has(currentChannel)) {
                channels.set(currentChannel, new Set());
            }
            channels.get(currentChannel).add(peerId);

            // Send existing peers in channel
            const peersInChannel = Array.from(channels.get(currentChannel)).filter(id => id!== peerId);

            // Notify existing users about new peer
            peersInChannel.forEach(id => {
                const client = clients.get(id);
                if (client) {
                    client.ws.send(JSON.stringify({ type: 'peer-join', peerId }));
                }
            });

            ws.send(JSON.stringify({ type: 'peers', peers: peersInChannel }));
            console.log(`✓ ${peerId.slice(0,8)} joined CH ${currentChannel} | Total: ${channels.get(currentChannel).size}`);
        }

        if (data.type === 'signal') {
            // Relay WebRTC signaling to target peer
            const target = clients.get(data.target);
            if (target && target.ws.readyState === WebSocket.OPEN) {
                target.ws.send(JSON.stringify({
                    type: 'signal',
                    from: peerId,
                    signal: data.signal
                }));
            }
        }
    });

    ws.on('close', () => {
        if (peerId && currentChannel) {
            clients.delete(peerId);
            if (channels.has(currentChannel)) {
                channels.get(currentChannel).delete(peerId);

                // Notify others
                channels.get(currentChannel).forEach(id => {
                    const client = clients.get(id);
                    if (client) {
                        client.ws.send(JSON.stringify({ type: 'peer-leave', peerId }));
                    }
                });

                // Clean empty channels
                if (channels.get(currentChannel).size === 0) {
                    channels.delete(currentChannel);
                }
            }
            console.log(`• ${peerId.slice(0,8)} left CH ${currentChannel}`);
        }
    });
});

// === HTML FILE ===
const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Walkie Pro - No DB</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
<script src="https://unpkg.com/react@18/umd/react.development.js"></script>
<script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
<style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap');
    * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    :root {
        --bg: #0a0a0f; --glass: rgba(255, 255, 255, 0.06); --glass-border: rgba(255, 255, 255, 0.12);
        --text: #ffffff; --text-dim: rgba(255, 255, 255, 0.6); --primary: #f97316;
        --success: #10b981; --danger: #ef4444; --live: #22c55e;
    }
    body { font-family: 'Inter', sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }
.bg-blur { position: fixed; width: 600px; height: 600px; border-radius: 50%; filter: blur(120px); opacity: 0.12; z-index: 0; animation: float 20s infinite ease-in-out; }
.bg-blur:nth-child(1) { background: #f97316; top: -200px; left: -200px; }
.bg-blur:nth-child(2) { background: #8b5cf6; bottom: -200px; right: -200px; animation-delay: 10s; }
    @keyframes float { 0%, 100% { transform: translate(0, 0) scale(1); } 50% { transform: translate(80px, 80px) scale(1.1); } }
.app { position: relative; z-index: 1; max-width: 500px; margin: 0 auto; padding: 20px; min-height: 100vh; display: flex; flex-direction: column; }
.header { text-align: center; margin-bottom: 30px; padding-top: 20px; }
.logo { font-family: 'Space Grotesk', sans-serif; font-size: 36px; font-weight: 700; background: linear-gradient(135deg, #fff, var(--primary)); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin-bottom: 8px; display: flex; align-items: center; justify-content: center; gap: 12px; }
.status-bar { display: flex; justify-content: space-between; align-items: center; background: var(--glass); backdrop-filter: blur(30px); border: 1px solid var(--glass-border); border-radius: 16px; padding: 16px 20px; margin-bottom: 24px; }
.status-item { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
.status-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--text-dim); }
.status-dot.live { background: var(--live); animation: pulse 2s infinite; }
    @keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.6; transform: scale(0.9); } }
.channel-selector { background: var(--glass); backdrop-filter: blur(30px); border: 1px solid var(--glass-border); border-radius: 20px; padding: 24px; margin-bottom: 24px; }
.label { font-size: 12px; font-weight: 700; color: var(--text-dim); margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
.channel-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; }
.channel-btn { padding: 14px; background: rgba(0, 0, 0, 0.3); border: 2px solid var(--glass-border); border-radius: 12px; color: var(--text); font-weight: 700; font-size: 16px; cursor: pointer; transition: 0.3s; font-family: 'Space Grotesk', sans-serif; }
.channel-btn:active { transform: scale(0.95); }
.channel-btn.active { background: linear-gradient(135deg, var(--primary), #ea580c); border-color: var(--primary); box-shadow: 0 8px 24px rgba(249, 115, 22, 0.4); }
.custom-channel { display: flex; gap: 10px; }
.input { flex: 1; padding: 14px 16px; background: rgba(0, 0, 0, 0.3); border: 2px solid var(--glass-border); border-radius: 12px; color: var(--text); font-size: 15px; font-family: inherit; transition: 0.3s; }
.input:focus { outline: none; border-color: var(--primary); background: rgba(249, 115, 22, 0.1); }
.btn { padding: 14px 24px; border: none; border-radius: 12px; background: linear-gradient(135deg, var(--primary), #ea580c); color: white; font-size: 15px; font-weight: 700; cursor: pointer; transition: 0.3s; }
.btn:active { transform: scale(0.97); }
.ptt-container { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; background: var(--glass); backdrop-filter: blur(30px); border: 1px solid var(--glass-border); border-radius: 24px; padding: 40px 20px; }
.ptt-btn { width: 200px; height: 200px; border-radius: 50%; background: radial-gradient(circle at 30% 30%, rgba(255,255,255,0.2), transparent), linear-gradient(135deg, #1a1a1a, #0a0a0f); border: 4px solid var(--glass-border); display: flex; align-items: center; justify-content: center; cursor: pointer; transition: 0.2s; user-select: none; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6); }
.ptt-btn:active { transform: scale(0.95); }
.ptt-btn.talking { background: radial-gradient(circle at 30% 30%, rgba(249,115,22,0.3), transparent), linear-gradient(135deg, var(--primary), #ea580c); border-color: var(--primary); animation: talkingPulse 1.5s infinite; }
    @keyframes talkingPulse { 0% { box-shadow: 0 0 0 0 rgba(249, 115, 22, 0.7); } 70% { box-shadow: 0 0 0 30px rgba(249, 115, 22, 0); } 100% { box-shadow: 0 0 0 0 rgba(249, 115, 22, 0); } }
.ptt-icon { font-size: 64px; color: var(--text); }
.ptt-btn.talking.ptt-icon { color: white; }
.ptt-text { margin-top: 24px; font-size: 14px; font-weight: 600; color: var(--text-dim); text-transform: uppercase; letter-spacing: 1px; }
.ptt-btn.talking +.ptt-text { color: var(--primary); }
.users-list { background: var(--glass); backdrop-filter: blur(30px); border: 1px solid var(--glass-border); border-radius: 20px; padding: 20px; margin-top: 24px; }
.user-item { display: flex; align-items: center; gap: 12px; padding: 12px; background: rgba(0, 0, 0, 0.2); border-radius: 12px; margin-bottom: 8px; }
.user-avatar { width: 40px; height: 40px; border-radius: 50%; background: linear-gradient(135deg, var(--primary), #ea580c); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 16px; }
.user-info { flex: 1; }
.user-name { font-weight: 600; font-size: 14px; }
.user-status { font-size: 12px; color: var(--text-dim); }
.talking-indicator { width: 8px; height: 8px; border-radius: 50%; background: var(--live); animation: pulse 1s infinite; }
.toast { position: fixed; top: 30px; left: 50%; transform: translateX(-50%); background: var(--glass); backdrop-filter: blur(30px); border: 1px solid var(--primary); padding: 16px 24px; border-radius: 14px; z-index: 1000; animation: slideDown 0.4s, fadeOut 0.4s 2.6s forwards; box-shadow: 0 8px 32px rgba(249, 115, 22, 0.3); font-weight: 600; display: flex; align-items: center; gap: 12px; max-width: 90%; }
    @keyframes slideDown { from { top: 0; opacity: 0; } to { top: 30px; opacity: 1; } }
    @keyframes fadeOut { to { opacity: 0; transform: translateX(-50%) translateY(-20px); } }
.mic-permission { background: rgba(239, 68, 68, 0.1); border: 1px solid var(--danger); border-radius: 16px; padding: 20px; text-align: center; margin-bottom: 24px; }
.mic-permission i { font-size: 48px; color: var(--danger); margin-bottom: 12px; }
</style>
</head>
<body>
    <div class="bg-blur"></div>
    <div class="bg-blur"></div>
    <div id="root"></div>

    <script type="text/babel">
        const { useState, useEffect, useRef } = React;

        function App() {
            const [ws, setWs] = useState(null);
            const [peerId] = useState('user_' + Math.random().toString(36).substr(2, 9));
            const [channel, setChannel] = useState('1');
            const [customChannel, setCustomChannel] = useState('');
            const [isTalking, setIsTalking] = useState(false);
            const [micStream, setMicStream] = useState(null);
            const [micPermission, setMicPermission] = useState('prompt');
            const [status, setStatus] = useState('disconnected');
            const [peers, setPeers] = useState([]);
            const [toast, setToast] = useState(null);
            const [currentSpeaker, setCurrentSpeaker] = useState(null);

            const peerConnections = useRef({});
            const wsRef = useRef(null);

            const showToast = (msg) => {
                setToast(msg);
                setTimeout(() => setToast(null), 3000);
            };

            useEffect(() => {
                const socket = new WebSocket(\`ws://\${window.location.host}\`);

                socket.onopen = () => {
                    setStatus('connected');
                    setWs(socket);
                    socket.send(JSON.stringify({ type: 'join', peerId, channel }));
                    showToast('Connected to server');
                };

                socket.onmessage = async (event) => {
                    const data = JSON.parse(event.data);

                    if (data.type === 'peers') {
                        setPeers(data.peers);
                        data.peers.forEach(createPeerConnection);
                    }

                    if (data.type === 'peer-join') {
                        setPeers(prev => [...prev, data.peerId]);
                        createPeerConnection(data.peerId);
                        showToast(\`\${data.peerId.slice(0,8)} joined\`);
                    }

                    if (data.type === 'peer-leave') {
                        setPeers(prev => prev.filter(p => p!== data.peerId));
                        if (peerConnections.current[data.peerId]) {
                            peerConnections.current[data.peerId].close();
                            delete peerConnections.current[data.peerId];
                        }
                    }

                    if (data.type === 'signal') {
                        handleSignal(data.from, data.signal);
                    }
                };

                socket.onclose = () => {
                    setStatus('disconnected');
                    showToast('Disconnected from server');
                };

                wsRef.current = socket;
                return () => socket.close();
            }, []);

            useEffect(() => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({ type: 'join', peerId, channel }));
                    Object.values(peerConnections.current).forEach(pc => pc.close());
                    peerConnections.current = {};
                    setPeers([]);
                }
            }, [channel]);

            useEffect(() => {
                navigator.mediaDevices.getUserMedia({ audio: true })
                  .then(stream => {
                        setMicStream(stream);
                        setMicPermission('granted');
                        stream.getTracks().forEach(t => t.enabled = false);
                    })
                  .catch(() => {
                        setMicPermission('denied');
                        showToast('Microphone access denied');
                    });
            }, []);

            const createPeerConnection = async (targetId) => {
                if (peerConnections.current[targetId]) return;

                const pc = new RTCPeerConnection({
                    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
                });

                if (micStream) {
                    micStream.getTracks().forEach(track => pc.addTrack(track, micStream));
                }

                pc.ontrack = (event) => {
                    const audio = new Audio();
                    audio.srcObject = event.streams[0];
                    audio.play();
                    setCurrentSpeaker(targetId);
                    setTimeout(() => setCurrentSpeaker(null), 2000);
                };

                pc.onicecandidate = (event) => {
                    if (event.candidate) {
                        wsRef.current.send(JSON.stringify({
                            type: 'signal',
                            target: targetId,
                            signal: { candidate: event.candidate }
                        }));
                    }
                };

                peerConnections.current[targetId] = pc;

                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                wsRef.current.send(JSON.stringify({
                    type: 'signal',
                    target: targetId,
                    signal: { sdp: pc.localDescription }
                }));
            };

            const handleSignal = async (fromId, signal) => {
                let pc = peerConnections.current[fromId];

                if (!pc) {
                    pc = new RTCPeerConnection({
                        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
                    });

                    if (micStream) {
                        micStream.getTracks().forEach(track => pc.addTrack(track, micStream));
                    }

                    pc.ontrack = (event) => {
                        const audio = new Audio();
                        audio.srcObject = event.streams[0];
                        audio.play();
                        setCurrentSpeaker(fromId);
                        setTimeout(() => setCurrentSpeaker(null), 2000);
                    };

                    pc.onicecandidate = (event) => {
                        if (event.candidate) {
                            wsRef.current.send(JSON.stringify({
                                type: 'signal',
                                target: fromId,
                                signal: { candidate: event.candidate }
                            }));
                        }
                    };

                    peerConnections.current[fromId] = pc;
                }

                if (signal.sdp) {
                    await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                    if (signal.sdp.type === 'offer') {
                        const answer = await pc.createAnswer();
                        await pc.setLocalDescription(answer);
                        wsRef.current.send(JSON.stringify({
                            type: 'signal',
                            target: fromId,
                            signal: { sdp: pc.localDescription }
                        }));
                    }
                } else if (signal.candidate) {
                    await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
                }
            };

            const startTalking = () => {
                if (!micStream || micPermission!== 'granted') {
                    showToast('Allow microphone access first');
                    return;
                }
                setIsTalking(true);
                micStream.getTracks().forEach(t => t.enabled = true);
            };

            const stopTalking = () => {
                setIsTalking(false);
                if (micStream) {
                    micStream.getTracks().forEach(t => t.enabled = false);
                }
            };

            const joinChannel = (ch) => {
                if (isTalking) stopTalking();
                setChannel(ch);
                showToast(\`Joined Channel \${ch}\`);
            };

            const joinCustomChannel = () => {
                if (customChannel.trim()) {
                    joinChannel(customChannel.trim());
                    setCustomChannel('');
                }
            };

            return (
                <div className="app">
                    {toast && (
                        <div className="toast">
                            <i className="fa-solid fa-circle-info"></i> {toast}
                        </div>
                    )}

                    <div className="header">
                        <div className="logo">
                            <i className="fa-solid fa-walkie-talkie"></i> WALKIE PRO
                        </div>
                    </div>

                    {micPermission === 'denied' && (
                        <div className="mic-permission">
                            <i className="fa-solid fa-microphone-slash"></i>
                            <p style={{fontWeight: 700, marginBottom: '8px'}}>Microphone Access Required</p>
                            <p style={{fontSize: '13px', color: 'var(--text-dim)'}}>
                                Click the 🔒 icon in your address bar and allow microphone
                            </p>
                        </div>
                    )}

                    <div className="status-bar">
                        <div className="status-item">
                            <div className={\`status-dot \${status}\`}></div>
                            {status === 'connected'? 'Online' : 'Offline'}
                        </div>
                        <div className="status-item">
                            <i className="fa-solid fa-broadcast-tower"></i> CH {channel}
                        </div>
                        <div className="status-item">
                            <i className="fa-solid fa-users"></i> {peers.length + 1}
                        </div>
                    </div>

                    <div className="channel-selector">
                        <div className="label">Select Channel</div>
                        <div className="channel-grid">
                            {[1,2,3,4,5,6].map(ch => (
                                <button
                                    key={ch}
                                    className={\`channel-btn \${channel === String(ch)? 'active' : ''}\`}
                                    onClick={() => joinChannel(String(ch))}
                                >
                                    {ch}
                                </button>
                            ))}
                        </div>
                        <div className="label">Custom Channel</div>
                        <div className="custom-channel">
                            <input
                                className="input"
                                placeholder="Enter channel name"
                                value={customChannel}
                                onChange={(e) => setCustomChannel(e.target.value)}
                                onKeyPress={(e) => e.key === 'Enter' && joinCustomChannel()}
                            />
                            <button className="btn" onClick={joinCustomChannel}>Join</button>
                        </div>
                    </div>

                    <div className="ptt-container">
                        <button
                            className={\`ptt-btn \${isTalking? 'talking' : ''}\`}
                            onMouseDown={startTalking}
                            onMouseUp={stopTalking}
                            onTouchStart={startTalking}
                            onTouchEnd={stopTalking}
                            onMouseLeave={stopTalking}
                        >
                            <i className={\`fa-solid \${isTalking? 'fa-microphone' : 'fa-microphone-slash'} ptt-icon\`}></i>
                        </button>
                        <div className="ptt-text">
                            {isTalking? 'Transmitting...' : 'Hold to Talk'}
                        </div>
                        {currentSpeaker && (
                            <div style={{marginTop: '20px', fontSize: '13px', color: 'var(--live)'}}>
                                <i className="fa-solid fa-circle" style={{fontSize: '8px'}}></i> {currentSpeaker.slice(0, 8)} speaking
                            </div>
                        )}
                    </div>

                    <div className="users-list">
                        <div className="label">Channel {channel} • {peers.length + 1} online</div>
                        <div className="user-item">
                            <div className="user-avatar">YOU</div>
                            <div className="user-info">
                                <div className="user-name">{peerId.slice(0, 8)}</div>
                                <div className="user-status">{isTalking? 'Speaking' : 'Listening'}</div>
                            </div>
                            {isTalking && <div className="talking-indicator"></div>}
                        </div>
                        {peers.map(p => (
                            <div key={p} className="user-item">
                                <div className="user-avatar">{p.slice(5, 7).toUpperCase()}</div>
                                <div className="user-info">
                                    <div className="user-name">{p.slice(0, 8)}</div>
                                    <div className="user-status">Listening</div>
                                </div>
                                {currentSpeaker === p && <div className="talking-indicator"></div>}
                            </div>
                        ))}
                    </div>
                </div>
            );
        }

        ReactDOM.render(<App />, document.getElementById('root'));
    </script>
</body>
</html>`;

// === EXPRESS ROUTES ===
app.get('/', (req, res) => {
    res.send(HTML);
});

// API endpoint to get live stats
app.get('/api/stats', (req, res) => {
    const channelStats = {};
    channels.forEach((users, name) => {
        channelStats[name] = users.size;
    });
    res.json({
        totalChannels: channels.size,
        totalUsers: clients.size,
        channels: channelStats
    });
});

// === START SERVER ===
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════╗
║ 🚀 Walkie Pro Server - No Database ║
╚════════════════════════════════════════╝

✅ Server: http://localhost:${PORT}
📡 WebSocket: ws://localhost:${PORT}
💾 Storage: In-Memory Only
📻 Open multiple tabs to test

Press Ctrl+C to stop
    `);
});
