import { io } from 'socket.io-client';
import { getSocketBaseUrl } from '../utils/apiBase';

const BACKEND_URL = getSocketBaseUrl();

class SocketService {
  constructor() {
    this.socket = null;
    this.isConnected = false;
    this.currentToken = null;
    this.connectionState = 'DISCONNECTED'; // 'CONNECTED' | 'RECONNECTING' | 'DISCONNECTED'
    this.connectionListeners = new Set();
    this.activeSubscriptions = new Map();
  }

  setConnectionState(nextState) {
    this.connectionState = nextState;
    this.connectionListeners.forEach((cb) => {
      try {
        cb(nextState);
      } catch (e) {
        console.warn('[CorridorX Socket] Listener error:', e);
      }
    });
  }

  getConnectionState() {
    return this.connectionState;
  }

  subscribeConnectionState(callback) {
    if (typeof callback !== 'function') return () => {};
    this.connectionListeners.add(callback);
    callback(this.connectionState);
    return () => {
      this.connectionListeners.delete(callback);
    };
  }

  connect(token = null) {
    const effectiveToken = token || this.currentToken || sessionStorage.getItem('corridorx_token');
    if (!effectiveToken) {
      this.setConnectionState('DISCONNECTED');
      return null;
    }

    if (this.socket && this.currentToken === effectiveToken) {
      if (!this.socket.connected) {
        this.setConnectionState('RECONNECTING');
        this.socket.connect();
      }
      return this.socket;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentToken = effectiveToken;
    this.setConnectionState('RECONNECTING');

    this.socket = io(BACKEND_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
      autoConnect: true,
      withCredentials: true,
      auth: { token: effectiveToken }
    });

    this.socket.on('connect', () => {
      this.isConnected = true;
      this.setConnectionState('CONNECTED');
      console.log(`[CorridorX Socket] Connected to coordination engine: ${this.socket.id}`);

      // Resubscribe to authorized active rooms after reconnect
      this.activeSubscriptions.forEach((room, roomType) => {
        this.socket.emit(`join:${roomType}`, room);
      });
    });

    this.socket.on('reconnect_attempt', () => {
      this.setConnectionState('RECONNECTING');
    });

    this.socket.on('disconnect', (reason) => {
      this.isConnected = false;
      this.setConnectionState(reason === 'io client disconnect' ? 'DISCONNECTED' : 'RECONNECTING');
      console.warn(`[CorridorX Socket] Disconnected: ${reason}`);
    });

    this.socket.on('connect_error', (err) => {
      this.isConnected = false;
      this.setConnectionState('DISCONNECTED');
      console.warn('[CorridorX Socket] Connection error:', err.message);
    });

    this.socket.on('auth:error', (payload) => {
      console.warn('[CorridorX Socket] Auth/Room rejected:', payload);
    });

    return this.socket;
  }

  // Authorized Room Subscription Methods
  joinTrip(tripId) {
    if (!tripId) return;
    this.activeSubscriptions.set('trip', tripId);
    if (this.socket && this.socket.connected) {
      this.socket.emit('join:trip', tripId);
    }
  }

  joinAmbulance(ambulanceId) {
    if (!ambulanceId) return;
    this.activeSubscriptions.set('ambulance', ambulanceId);
    if (this.socket && this.socket.connected) {
      this.socket.emit('join:ambulance', ambulanceId);
    }
  }

  joinV2I(deviceId) {
    if (!deviceId) return;
    this.activeSubscriptions.set('v2i', deviceId);
    if (this.socket && this.socket.connected) {
      this.socket.emit('join:v2i', deviceId);
    }
  }

  joinV2V(deviceId) {
    if (!deviceId) return;
    this.activeSubscriptions.set('v2v', deviceId);
    if (this.socket && this.socket.connected) {
      this.socket.emit('join:v2v', deviceId);
    }
  }

  // Emitters
  sendAmbulanceTelemetry(payload) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('ambulance:telemetry', payload);
    }
  }

  updateAmbulanceStatus(ambulanceId, status) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('ambulance:status', { ambulanceId, status });
    }
  }

  // Listeners
  onDispatchOffer(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('dispatch:offer', callback);
    return () => this.socket?.off('dispatch:offer', callback);
  }

  onDispatchOfferExpired(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('dispatch:offerExpired', callback);
    this.socket.on('dispatch:offerCleared', callback);
    return () => {
      this.socket?.off('dispatch:offerExpired', callback);
      this.socket?.off('dispatch:offerCleared', callback);
    };
  }

  onDispatchSearching(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('dispatch:searching', callback);
    return () => this.socket?.off('dispatch:searching', callback);
  }

  onDispatchUnavailable(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('dispatch:unavailable', callback);
    return () => this.socket?.off('dispatch:unavailable', callback);
  }

  onTripAssigned(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:assigned', callback);
    return () => this.socket?.off('trip:assigned', callback);
  }

  onTripSynced(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:synced', callback);
    return () => this.socket?.off('trip:synced', callback);
  }

  onTripCancelled(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:cancelled', callback);
    return () => this.socket?.off('trip:cancelled', callback);
  }

  onTripCompleted(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:completed', callback);
    return () => this.socket?.off('trip:completed', callback);
  }
  onTripLocation(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:locationUpdated', callback);
    return () => this.socket?.off('trip:locationUpdated', callback);
  }

  onTripEta(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:etaUpdated', callback);
    return () => this.socket?.off('trip:etaUpdated', callback);
  }

  onTripStatusChanged(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('trip:statusChanged', callback);
    return () => this.socket?.off('trip:statusChanged', callback);
  }

  onCorridorUpdate(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('corridor:node-update', callback);
    return () => this.socket?.off('corridor:node-update', callback);
  }

  onV2VAlert(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2v:alert', callback);
    return () => this.socket?.off('v2v:alert', callback);
  }

  onV2VCleared(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2v:cleared', callback);
    return () => this.socket?.off('v2v:cleared', callback);
  }

  onV2VVehicleUpdated(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2v:vehicleUpdated', callback);
    return () => this.socket?.off('v2v:vehicleUpdated', callback);
  }

  onV2IAlert(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2i:alert', callback);
    return () => this.socket?.off('v2i:alert', callback);
  }

  onV2ICleared(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2i:cleared', callback);
    return () => this.socket?.off('v2i:cleared', callback);
  }

  onV2IJunctionAlerts(callback) {
    if (!this.socket && !this.connect()) return () => {};
    this.socket.on('v2i:junction-alerts', callback);
    return () => this.socket?.off('v2i:junction-alerts', callback);
  }

  disconnect() {
    this.activeSubscriptions.clear();
    this.currentToken = null;
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
    }
    this.setConnectionState('DISCONNECTED');
  }
}

export const socketService = new SocketService();
export default socketService;
