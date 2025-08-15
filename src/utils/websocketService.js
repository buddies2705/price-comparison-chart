import { createClient } from 'graphql-ws';

export class WebSocketService {
  constructor(endpoint, token) {
    this.endpoint = endpoint;
    this.token = token;
    this.client = null;
    this.unsubscribe = null;
    this.keepAliveInterval = null;
    this.lastKeepAlive = Date.now();
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.isConnecting = false;
  }

  buildSubscriptionQuery(baseId, quoteId) {
    return `subscription {
  Trading {
    Pairs(
      where: {Interval: {Time: {Duration: {eq: 1}}}, Currency: {Id: {is: \"${baseId}\"}}, QuoteCurrency: {Id: {is: \"${quoteId}\"}}}
    ) {
      Block { Time }
      Currency { Name Id }
      Market { Name NetworkBid Network Address }
      Price { IsQuotedInUsd Average { Mean } }
      QuoteCurrency { Id Symbol Name }
      QuoteToken { Symbol Name Id NetworkBid Network Did Address }
      Token { Symbol Id Address Name Id NetworkBid }
    }
  }
}`;
  }

  connect(baseId, quoteId, callbacks) {
    if (this.isConnecting) return;
    this.isConnecting = true;

    try {
      console.log('=== STARTING WEBSOCKET CONNECTION ===');
      console.log('URL:', this.endpoint);
      console.log('Base currency ID:', baseId);
      console.log('Quote currency ID:', quoteId);
      
      if (callbacks.onStatusChange) {
        callbacks.onStatusChange('Connecting…');
      }

      const client = createClient({ 
        url: `${this.endpoint}?token=${this.token}`,
        retryAttempts: 5,
        retryWait: (retryCount) => Math.min(1000 * Math.pow(2, retryCount), 10000),
        shouldRetry: (errOrCloseEvent) => {
          return errOrCloseEvent.code !== 4401 && errOrCloseEvent.code !== 4403;
        },
        lazyCloseTimeout: 10000,
        keepAlive: 10000
      });

      this.client = client;

      client.on('connected', () => {
        try {
          console.log('WebSocket connected successfully');
          if (callbacks.onStatusChange) {
            callbacks.onStatusChange('Connected');
          }
          this.reconnectAttempts = 0;
          this.lastKeepAlive = Date.now();
          this.isConnecting = false;
        } catch (e) {
          console.error('Error in connected handler:', e);
          if (callbacks.onStatusChange) {
            callbacks.onStatusChange('Error');
          }
        }
      });

      client.on('closed', (event) => {
        try {
          console.log('WebSocket connection closed:', event);
          if (callbacks.onStatusChange) {
            callbacks.onStatusChange('Disconnected');
          }
          this.isConnecting = false;
        } catch (e) {
          console.error('Error in closed handler:', e);
        }
      });

      client.on('error', (error) => {
        try {
          console.error('WebSocket connection error:', error);
          if (callbacks.onStatusChange) {
            callbacks.onStatusChange('Error');
          }
          this.isConnecting = false;
        } catch (e) {
          console.error('Error in error handler:', e);
        }
      });

      // Monitor for keep-alive messages and reconnect if needed
      setTimeout(() => {
        this.keepAliveInterval = setInterval(() => {
          if (!this.client) {
            console.log('WebSocket client is null, clearing keep-alive interval');
            clearInterval(this.keepAliveInterval);
            return;
          }
          
          const now = Date.now();
          if (now - this.lastKeepAlive > 30000) {
            console.log('No keep-alive received for 30 seconds, checking reconnection...');
            
            if (this.reconnectAttempts < this.maxReconnectAttempts) {
              this.reconnectAttempts += 1;
              console.log(`Reconnection attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
              this.disconnect();
              setTimeout(() => {
                if (callbacks.onReconnect) {
                  callbacks.onReconnect();
                }
              }, 5000);
            } else {
              console.log('Max reconnection attempts reached, stopping reconnection attempts');
              if (callbacks.onStatusChange) {
                callbacks.onStatusChange('Max Reconnect Attempts Reached');
              }
            }
          }
        }, 10000);
      }, 15000);

      this.unsubscribe = client.subscribe(
        { query: this.buildSubscriptionQuery(baseId, quoteId) },
        {
          next: (msg) => {
            try {
              console.log('WebSocket message received:', msg);
              
              this.lastKeepAlive = Date.now();
              
              if (msg.errors && msg.errors.length > 0) {
                console.error('GraphQL errors in subscription:', msg.errors);
                if (callbacks.onStatusChange) {
                  callbacks.onStatusChange('Error');
                }
                return;
              }
              
              if (msg.type === 'ka') {
                console.log('Received keep-alive message');
                return;
              }
              
              if (callbacks.onStatusChange) {
                callbacks.onStatusChange('Live');
              }

              const pairs = msg?.data?.Trading?.Pairs || [];
              if (!pairs.length) return;

              if (callbacks.onData) {
                callbacks.onData(pairs);
              }
            } catch (e) {
              console.error('Error in subscription next handler:', e);
              if (callbacks.onStatusChange) {
                callbacks.onStatusChange('Error');
              }
            }
          },
          error: (err) => {
            try {
              console.error('Subscription error:', err);
              if (callbacks.onStatusChange) {
                callbacks.onStatusChange('Error');
              }
              if (callbacks.onReconnect) {
                setTimeout(() => {
                  callbacks.onReconnect();
                }, 5000);
              }
            } catch (e) {
              console.error('Error in subscription error handler:', e);
            }
          },
          complete: () => {
            try {
              if (callbacks.onStatusChange) {
                callbacks.onStatusChange('Disconnected');
              }
            } catch (e) {
              console.error('Error in subscription complete handler:', e);
            }
          }
        }
      );
    } catch (e) {
      console.error('Failed to start live connection', e);
      if (callbacks.onStatusChange) {
        callbacks.onStatusChange('Error');
      }
      this.isConnecting = false;
    }
  }

  disconnect() {
    try {
      console.log('Disconnecting WebSocket...');
      
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      
      if (this.keepAliveInterval) {
        clearInterval(this.keepAliveInterval);
        this.keepAliveInterval = null;
      }
      
      if (this.client) {
        this.client.dispose();
        this.client = null;
      }
      
      this.isConnecting = false;
    } catch (e) {
      console.error('Failed to stop live subscription', e);
    }
  }

  isConnected() {
    return this.client !== null;
  }
}
