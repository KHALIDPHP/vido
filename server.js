const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Serve static assets from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Matchmaking state
let waitingQueue = [];
const activeMatches = new Map(); // socket.id -> { partnerId, roomId }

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

        // Notify both clients. One is designated as initiator (creates the WebRTC offer)
        socket.emit('matched', { partnerId, roomId, initiator: true });
        partnerSocket.emit('matched', { partnerId: socket.id, roomId, initiator: false });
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

  // 2. Signaling Relay (SDP offer/answer, ICE Candidates)
  socket.on('signal', (data) => {
    const { to, sdp, candidate } = data;
    
    // Security check: Verify they are actually matched
    const match = activeMatches.get(socket.id);
    if (!match || match.partnerId !== to) {
      console.warn(`[Signaling Warning] Unauthorized signaling attempt from ${socket.id} to ${to}`);
      return;
    }

    // Relay the signal to partner
    io.to(to).emit('signal', {
      from: socket.id,
      sdp,
      candidate
    });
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
