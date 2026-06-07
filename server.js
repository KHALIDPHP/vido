const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { AccessToken } = require('livekit-server-sdk');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// LiveKit Credentials
const LIVEKIT_URL = process.env.LIVEKIT_URL || 'wss://khalid-zbsxd6gh.livekit.cloud';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || 'APIAajqSpecp9CW';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'Sqg5WZrNRm7bbfWFeMCdWlHPpLlZkaPpdth7mPeHcIJA';

// Serve static assets from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Matchmaking state
let waitingQueue = [];
const activeMatches = new Map(); // socket.id -> { partnerId, roomId }

// Helper to generate LiveKit Access Tokens
async function generateLiveKitToken(roomId, socketId) {
  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: socketId,
  });
  token.addGrant({ roomJoin: true, room: roomId });
  return await token.toJwt();
}

io.on('connection', (socket) => {
  console.log(`[Socket Connected] ID: ${socket.id}`);

  // 1. Find Match request
  socket.on('find-match', () => {
    // If already waiting, don't duplicate
    if (waitingQueue.includes(socket.id)) {
      return;
    }

    // Clean up any existing matches if they somehow had one
    cleanUpExistingMatch(socket.id);

    console.log(`[Queue] Socket ${socket.id} joined the matchmaking queue.`);

    // If there is someone waiting in the queue
    if (waitingQueue.length > 0) {
      // Get partner
      const partnerId = waitingQueue.shift();
      
      // Double check if partner is still connected and not self
      if (partnerId === socket.id) {
        waitingQueue.push(socket.id);
        return;
      }

      const roomId = `room_${socket.id}_${partnerId}`;

      // Set active match info
      activeMatches.set(socket.id, { partnerId, roomId });
      activeMatches.set(partnerId, { partnerId: socket.id, roomId });

      console.log(`[Match Found] Room: ${roomId} created for ${socket.id} and ${partnerId}`);

      // Let both sockets join the Room
      const partnerSocket = io.sockets.sockets.get(partnerId);
      if (partnerSocket) {
        socket.join(roomId);
        partnerSocket.join(roomId);

        // Generate LiveKit tokens for both matched users and send them
        Promise.all([
          generateLiveKitToken(roomId, socket.id),
          generateLiveKitToken(roomId, partnerId)
        ]).then(([tokenA, tokenB]) => {
          socket.emit('matched', { partnerId, roomId, livekitUrl: LIVEKIT_URL, token: tokenA });
          partnerSocket.emit('matched', { partnerId: socket.id, roomId, livekitUrl: LIVEKIT_URL, token: tokenB });
        }).catch((err) => {
          console.error('[LiveKit] Token generation error:', err);
          activeMatches.delete(socket.id);
          activeMatches.delete(partnerId);
          socket.emit('searching');
          partnerSocket.emit('searching');
        });

      } else {
        // Partner disconnected while waiting. Put this user back in queue.
        console.log(`[Queue Error] Partner ${partnerId} disconnected before matchmaking completed. Re-queuing ${socket.id}`);
        activeMatches.delete(socket.id);
        waitingQueue.push(socket.id);
        socket.emit('searching');
      }
    } else {
      // No one waiting, add to queue
      waitingQueue.push(socket.id);
      socket.emit('searching');
      console.log(`[Queue Status] Queue length: ${waitingQueue.length}`);
    }
  });

  // 3. Text Message Relay
  socket.on('send-message', (data) => {
    const { text } = data;
    const match = activeMatches.get(socket.id);
    if (match) {
      io.to(match.partnerId).emit('receive-message', {
        from: socket.id,
        text
      });
      console.log(`[Chat] Msg from ${socket.id} to ${match.partnerId}: "${text}"`);
    }
  });

  // 4. Skip / Leave Match
  socket.on('skip-match', () => {
    console.log(`[Skip] Socket ${socket.id} requested skip.`);
    cleanUpExistingMatch(socket.id);
  });

  // 5. Disconnect
  socket.on('disconnect', () => {
    console.log(`[Socket Disconnected] ID: ${socket.id}`);
    
    // Remove from queue
    waitingQueue = waitingQueue.filter(id => id !== socket.id);
    
    // Clean up active match
    cleanUpExistingMatch(socket.id);
  });
});

/**
 * Utility helper to terminate a match, notify the partner, and clean memory.
 */
function cleanUpExistingMatch(socketId) {
  const match = activeMatches.get(socketId);
  if (match) {
    const { partnerId, roomId } = match;
    console.log(`[Match Cleanup] Terminating room ${roomId} between ${socketId} and ${partnerId}`);

    // Remove from active matches map
    activeMatches.delete(socketId);
    activeMatches.delete(partnerId);

    // Get partner socket and notify them they were skipped
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (partnerSocket) {
      partnerSocket.leave(roomId);
      partnerSocket.emit('peer-left');
    }

    // Leave room
    const currentSocket = io.sockets.sockets.get(socketId);
    if (currentSocket) {
      currentSocket.leave(roomId);
    }
  }
}

server.listen(PORT, () => {
  console.log(`===================================================`);
  console.log(`  Ziera WebRTC Server listening on port ${PORT}`);
  console.log(`  Local URL: http://localhost:${PORT}`);
  console.log(`===================================================`);
});
