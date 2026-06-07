// Initialize Socket.io connection
const socket = io();

// UI Elements
const welcomeModal = document.getElementById('welcome-modal');
const usernameInput = document.getElementById('username-input');
const btnStart = document.getElementById('btn-start');
const radarOverlay = document.getElementById('radar-overlay');
const radarTitle = document.getElementById('radar-title');
const connectionStatus = document.getElementById('connection-status');
const statusDot = document.querySelector('.status-dot');
const remoteVideo = document.getElementById('remote-video');
const localVideo = document.getElementById('local-video');
const remoteLabel = document.getElementById('remote-label');
const notificationToast = document.getElementById('notification-toast');
const toastMessage = document.getElementById('toast-message');

// Chat UI Elements
const chatDrawer = document.getElementById('chat-drawer');
const btnToggleChat = document.getElementById('btn-toggle-chat');
const btnCloseChat = document.getElementById('btn-close-chat');
const chatMessages = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const chatBadge = document.getElementById('chat-badge');

// Control Buttons
const btnToggleMic = document.getElementById('btn-toggle-mic');
const btnToggleCam = document.getElementById('btn-toggle-cam');
const btnSkip = document.getElementById('btn-skip');

// LiveKit State Variables
let localStream = null;
let livekitRoom = null;
let matchedPartnerId = null;
let currentRoomId = null;

// Media Settings State
let isMicMuted = false;
let isCamOff = false;
let canvasSimulationInterval = null;

// Audio context reference for simulation
let simAudioContext = null;

// Swiping Drag State Variables
const remoteVideoContainer = document.querySelector('.remote-video-container');
let isDragging = false;
let startY = 0;
let currentY = 0;
const dragThreshold = -120; // Skip if dragged up by 120px

// Initialize Lucide Icons
lucide.createIcons();

/* ==========================================================================
   Welcome & Initialization
   ========================================================================== */

btnStart.addEventListener('click', async () => {
  const username = usernameInput.value.trim() || 'شريك';
  welcomeModal.style.display = 'none';
  
  // 1. Prompt for Camera/Mic
  showToast('يرجى السماح بصلاحيات الكاميرا والميكروفون للبدء...');
  await initLocalMedia(username);

  // 2. Start Matchmaking Queue
  startSearch();
});

/* ==========================================================================
   Media Stream Setup & Simulation Fallback
   ========================================================================== */

async function initLocalMedia(username) {
  try {
    // Attempt to request actual camera/mic access
    localStream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: 'user'
      },
      audio: true
    });
    
    localVideo.srcObject = localStream;
    console.log('[Media] Successfully obtained camera and mic streams.');
  } catch (err) {
    console.warn('[Media] Permission denied or camera not found. Triggering canvas simulation...', err);
    showToast('الكاميرا غير متوفرة. تم تفعيل الكاميرا الافتراضية.');
    
    // Fallback: Generate a high-fidelity dynamic canvas animation stream
    localStream = generateSimulatedStream(username);
    localVideo.srcObject = localStream;
  }
}

/**
 * Generates an active 2D animated canvas stream + dummy audio track
 * to allow fully testing WebRTC without a real webcam or microphone.
 */
function generateSimulatedStream(username) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  
  let angle = 0;
  let bubblePos = 0;

  // Render loop for the virtual camera stream
  canvasSimulationInterval = setInterval(() => {
    // Background - Dark Slate
    ctx.fillStyle = '#0a0b10';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Decorative Rotating Radial Gradient
    angle += 0.03;
    bubblePos = Math.sin(angle) * 50;
    
    const gradient = ctx.createRadialGradient(
      320 + Math.cos(angle) * 120, 240 + Math.sin(angle) * 80, 20,
      320, 240, 280
    );
    gradient.addColorStop(0, '#06b6d4'); // Cyan glow
    gradient.addColorStop(0.6, '#8b5cf6'); // Purple glow
    gradient.addColorStop(1, '#0a0b10');
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Grid lines for high tech look
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let i = 0; i < canvas.width; i += 40) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, canvas.height);
      ctx.stroke();
    }
    for (let j = 0; j < canvas.height; j += 40) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(canvas.width, j);
      ctx.stroke();
    }

    // Centered status text
    ctx.font = 'bold 28px Cairo, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText('Ziera - كاميرا افتراضية', 320, 180);
    
    ctx.font = '600 18px Cairo, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText(`المستخدم: ${username}`, 320, 220);

    ctx.font = '400 16px Cairo, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillText('البث المباشر يعمل بشكل طبيعي بنظام المحاكاة', 320, 260);

    // Pulsing visual indicator
    const pulseRadius = 15 + Math.abs(Math.sin(angle * 2)) * 10;
    ctx.fillStyle = 'rgba(6, 182, 212, 0.4)';
    ctx.beginPath();
    ctx.arc(320, 330, pulseRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#06b6d4';
    ctx.beginPath();
    ctx.arc(320, 330, 8, 0, Math.PI * 2);
    ctx.fill();

    // Timestamp
    ctx.font = '14px Outfit, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText(new Date().toISOString(), 320, 440);
  }, 1000 / 30); // 30 FPS

  // 1. Capture stream from canvas
  const stream = canvas.captureStream(30);

  // 2. Generate dummy silent audio track to prevent WebRTC initialization failure
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    simAudioContext = new AudioContextClass();
    const oscillator = simAudioContext.createOscillator();
    const dst = simAudioContext.createMediaStreamDestination();
    oscillator.connect(dst);
    oscillator.start();
    const dummyAudioTrack = dst.stream.getAudioTracks()[0];
    stream.addTrack(dummyAudioTrack);
  } catch (audioErr) {
    console.error('[Audio Simulation] Failed to create dummy audio track:', audioErr);
  }

  return stream;
}

/* ==========================================================================
   Socket Matchmaking Actions
   ========================================================================== */

function startSearch() {
  console.log('[Socket] Sending find-match request.');
  
  // Set UI state to searching
  radarOverlay.classList.add('active');
  radarTitle.innerText = 'البحث عن شريك...';
  statusDot.className = 'status-dot searching';
  connectionStatus.innerText = 'جاري البحث...';
  
  // Clear any residual remote video
  remoteVideo.srcObject = null;
  remoteLabel.querySelector('span').innerText = 'بانتظار شريك...';

  // Request match from server
  socket.emit('find-match');
}

// Listen for matched state
socket.on('matched', async (data) => {
  const { partnerId, roomId, livekitUrl, token } = data;
  console.log(`[Socket] Matched in Room: ${roomId}. Joining LiveKit SFU...`);
  
  matchedPartnerId = partnerId;
  currentRoomId = roomId;

  // Add TikTok-style slide-up animation class
  remoteVideoContainer.classList.add('slide-up-in');
  setTimeout(() => {
    remoteVideoContainer.classList.remove('slide-up-in');
  }, 600);

  // Update Status UI
  radarOverlay.classList.remove('active');
  statusDot.className = 'status-dot pulsing';
  connectionStatus.innerText = 'متصل بالمطابقة';
  remoteLabel.querySelector('span').innerText = `مستخدم عشوائي (${partnerId.slice(0, 5)})`;
  
  showToast('تمت مطابقتك! بدء الاتصال الفوري...');

  // Connect to LiveKit Room
  await setupLiveKitRoom(livekitUrl, token);
});

// Listen for peer departure
socket.on('peer-left', () => {
  console.log('[Socket] Partner disconnected or skipped.');
  showToast('غادر الشريك المحادثة. جاري البحث عن شريك جديد...');
  resetRTC();
  startSearch();
});

// Socket state events
socket.on('searching', () => {
  console.log('[Socket] Server reports waiting for partner.');
});

socket.on('connect', () => {
  console.log('[Socket] Reconnected to server.');
  statusDot.className = 'status-dot pulsing';
  connectionStatus.innerText = 'متصل';
});

socket.on('disconnect', () => {
  console.warn('[Socket] Disconnected from server.');
  statusDot.className = 'status-dot disconnected';
  connectionStatus.innerText = 'غير متصل';
  showToast('فُقد الاتصال بالسيرفر. جاري المحاولة مرة أخرى...');
  resetRTC();
});

/* ==========================================================================
   LiveKit Connection & Room Logic
   ========================================================================== */

async function setupLiveKitRoom(livekitUrl, token) {
  resetRTCStateOnly(); // Clear previous connection if exists

  try {
    // Create new LiveKit Room instance using global LivekitClient UMD
    livekitRoom = new LivekitClient.Room({
      adaptiveStream: true,
      dynacast: true,
      publishDefaults: {
        videoSimulcast: true
      }
    });

    // Event: Track Subscribed (Remote participant's video or audio is received)
    livekitRoom.on(LivekitClient.RoomEvent.TrackSubscribed, (track, publication, participant) => {
      console.log(`[LiveKit] Remote track subscribed: ${track.kind} from ${participant.identity}`);
      
      if (track.kind === LivekitClient.Track.Kind.Video) {
        track.attach(remoteVideo);
      } else if (track.kind === LivekitClient.Track.Kind.Audio) {
        const audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        document.body.appendChild(audioEl);
        track.attach(audioEl);
        
        // Track element so we can detach and remove it on unsubscribe
        track.attachedAudioEl = audioEl;
      }
    });

    // Event: Track Unsubscribed
    livekitRoom.on(LivekitClient.RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      console.log(`[LiveKit] Remote track unsubscribed: ${track.kind}`);
      track.detach();
      
      if (track.attachedAudioEl) {
        track.attachedAudioEl.remove();
        delete track.attachedAudioEl;
      }
    });

    // 1. Connect to LiveKit SFU Cloud
    console.log('[LiveKit] Connecting to server room...');
    await livekitRoom.connect(livekitUrl, token);
    console.log('[LiveKit] Connected to room successfully!');

    // 2. Publish local camera and microphone stream
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      const audioTrack = localStream.getAudioTracks()[0];

      if (videoTrack) {
        const localVideoTrack = new LivekitClient.LocalVideoTrack(videoTrack);
        await livekitRoom.localParticipant.publishTrack(localVideoTrack);
        console.log('[LiveKit] Published local video track.');
      }

      if (audioTrack) {
        const localAudioTrack = new LivekitClient.LocalAudioTrack(audioTrack);
        await livekitRoom.localParticipant.publishTrack(localAudioTrack);
        console.log('[LiveKit] Published local audio track.');
      }
    }
  } catch (err) {
    console.error('[LiveKit] Error connecting to room:', err);
    showToast('خطأ في الاتصال بسيرفر البث.');
  }
}

/* ==========================================================================
   Clean Up and Resets
   ========================================================================== */

function resetRTCStateOnly() {
  if (livekitRoom) {
    livekitRoom.disconnect();
    livekitRoom = null;
  }
}

function resetRTC() {
  resetRTCStateOnly();
  matchedPartnerId = null;
  currentRoomId = null;
  remoteVideo.srcObject = null;
  
  // Clear chat panel
  chatMessages.innerHTML = `
    <div class="system-message">
      تم إنهاء المحادثة السابقة. يتم البحث عن شريك جديد...
    </div>
  `;
}

/* ==========================================================================
   Action & Control Triggers
   ========================================================================== */

// Skip Match / Match Next
btnSkip.addEventListener('click', () => {
  console.log('[UI] Skip button clicked.');
  triggerSwipeSkip();
});

// Toggle microphone
btnToggleMic.addEventListener('click', () => {
  isMicMuted = !isMicMuted;
  
  if (localStream) {
    localStream.getAudioTracks().forEach(track => {
      track.enabled = !isMicMuted;
    });
  }

  if (isMicMuted) {
    btnToggleMic.classList.add('disabled');
    btnToggleMic.innerHTML = '<i data-lucide="mic-off"></i>';
    showToast('تم كتم الميكروفون');
  } else {
    btnToggleMic.classList.remove('disabled');
    btnToggleMic.innerHTML = '<i data-lucide="mic"></i>';
    showToast('تم تفعيل الميكروفون');
  }
  lucide.createIcons();
});

// Toggle camera
btnToggleCam.addEventListener('click', () => {
  isCamOff = !isCamOff;
  
  if (localStream) {
    localStream.getVideoTracks().forEach(track => {
      track.enabled = !isCamOff;
    });
  }

  if (isCamOff) {
    btnToggleCam.classList.add('disabled');
    btnToggleCam.innerHTML = '<i data-lucide="video-off"></i>';
    showToast('تم إيقاف الكاميرا');
  } else {
    btnToggleCam.classList.remove('disabled');
    btnToggleCam.innerHTML = '<i data-lucide="video"></i>';
    showToast('تم تشغيل الكاميرا');
  }
  lucide.createIcons();
});

/* ==========================================================================
   Text Chat Control & Handling
   ========================================================================== */

btnToggleChat.addEventListener('click', () => {
  chatDrawer.classList.toggle('active');
  
  // Hide unread badge when chat is opened
  if (chatDrawer.classList.contains('active')) {
    chatBadge.classList.remove('active');
  }
});

btnCloseChat.addEventListener('click', () => {
  chatDrawer.classList.remove('active');
});

// Submit message
chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  
  if (!text) return;
  
  if (!matchedPartnerId) {
    showToast('يجب أن تكون متصلاً بشريك للدردشة!');
    return;
  }

  // Send to server
  socket.emit('send-message', { text });
  
  // Add bubble to own chat screen
  appendChatBubble(text, 'local');
  chatInput.value = '';
});

// Receive message
socket.on('receive-message', (data) => {
  const { text } = data;
  appendChatBubble(text, 'remote');

  // Trigger notification badge if chat drawer is hidden
  if (!chatDrawer.classList.contains('active')) {
    chatBadge.classList.add('active');
    showToast('رسالة نصية جديدة من شريكك');
  }
});

function appendChatBubble(text, sender) {
  const bubble = document.createElement('div');
  bubble.className = `chat-bubble ${sender}`;
  bubble.innerText = text;
  
  chatMessages.appendChild(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

/* ==========================================================================
   TikTok Swiping Gesture Listeners
   ========================================================================== */

remoteVideoContainer.addEventListener('pointerdown', (e) => {
  // Only allow dragging if we are actually connected to someone
  if (!matchedPartnerId) return;

  isDragging = true;
  startY = e.clientY;
  currentY = e.clientY;
  
  remoteVideoContainer.setPointerCapture(e.pointerId);
  remoteVideoContainer.classList.remove('resetting');
});

remoteVideoContainer.addEventListener('pointermove', (e) => {
  if (!isDragging) return;

  currentY = e.clientY;
  const dY = currentY - startY;

  // Only allow dragging upwards (negative vertical offset)
  if (dY < 0) {
    remoteVideoContainer.style.transform = `translateY(${dY}px)`;
    
    // Smoothly decrease opacity as we drag further up
    const opacity = Math.max(0.3, 1 + (dY / 300));
    remoteVideoContainer.style.opacity = opacity;
  }
});

remoteVideoContainer.addEventListener('pointerup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  remoteVideoContainer.releasePointerCapture(e.pointerId);

  const dY = currentY - startY;

  if (dY < dragThreshold) {
    // Threshold reached - Trigger Match Skip
    triggerSwipeSkip();
  } else {
    // Snap back to center
    remoteVideoContainer.classList.add('resetting');
    remoteVideoContainer.style.transform = 'translateY(0)';
    remoteVideoContainer.style.opacity = '1';

    // Clear transition settings after snapping completes
    setTimeout(() => {
      remoteVideoContainer.classList.remove('resetting');
    }, 300);
  }
});

remoteVideoContainer.addEventListener('pointercancel', () => {
  if (!isDragging) return;
  isDragging = false;
  remoteVideoContainer.style.transform = 'translateY(0)';
  remoteVideoContainer.style.opacity = '1';
});

async function triggerSwipeSkip() {
  console.log('[Swipe] Executing vertical slide-out transition.');
  
  // 1. Play sliding animation
  remoteVideoContainer.classList.add('slide-up-out');
  
  // 2. Clear state and fetch new match after animation completes
  setTimeout(() => {
    socket.emit('skip-match');
    resetRTC();
    startSearch();
    
    // Clean styling states
    remoteVideoContainer.classList.remove('slide-up-out');
    remoteVideoContainer.style.transform = '';
    remoteVideoContainer.style.opacity = '';
  }, 400);
}

/* ==========================================================================
   Helper Utilities
   ========================================================================== */

function showToast(message) {
  toastMessage.innerText = message;
  notificationToast.classList.add('active');
  
  setTimeout(() => {
    notificationToast.classList.remove('active');
  }, 3500);
}
