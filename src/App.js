import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  TimeScale,
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import zoomPlugin from 'chartjs-plugin-zoom';
import { createClient } from 'graphql-ws';
import './App.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  TimeScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  zoomPlugin
);

function App() {
  const [bitcoinData, setBitcoinData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isLive, setIsLive] = useState(false);
  const [liveStatus, setLiveStatus] = useState('Disconnected');
  const [followLive, setFollowLive] = useState(true);

  const [currencies, setCurrencies] = useState(() => {
    // Try to get currencies from localStorage on component mount
    const stored = localStorage.getItem('bitquery_currencies');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        console.log('Loaded currencies from localStorage:', parsed.length);
        return parsed;
      } catch (e) {
        console.error('Failed to parse stored currencies:', e);
      }
    }
    return [];
  });
  const [currenciesLoading, setCurrenciesLoading] = useState(false);
  const [baseId, setBaseId] = useState('bid:bitcoin');
  const [quoteId, setQuoteId] = useState('usdt');
  const [bitqueryToken, setBitqueryToken] = useState(() => {
    // Try to get token from localStorage on component mount
    return localStorage.getItem('bitquery_token') || '';
  });
  const [tokenValid, setTokenValid] = useState(() => {
    // Check if we have a valid token in localStorage
    return !!localStorage.getItem('bitquery_token');
  });
  const [currenciesApplied, setCurrenciesApplied] = useState(true);
  const [pendingBaseId, setPendingBaseId] = useState('bid:bitcoin');
  const [pendingQuoteId, setPendingQuoteId] = useState('usdt');

  const wsClientRef = useRef(null);
  const unsubscribeRef = useRef(null);

  // Track current view window and whether the user pinned it via pan/zoom
  const viewWindowRef = useRef({ xMin: undefined, xMax: undefined });
  const userPinnedRef = useRef(false);
  // Track recently updated tokenIds for blink effect
  const blinkUpdatedRef = useRef(new Map()); // tokenId -> timestamp(ms)
  // Apply default 15m range only once when chart is first ready
  const appliedDefaultRangeRef = useRef(false);
  const lastKeepAliveRef = useRef(Date.now());
  const reconnectAttemptsRef = useRef(0);
  const maxReconnectAttempts = 5;

  // Custom plugin to draw a blinking dot on the latest point of recently updated datasets
  const blinkPlugin = useMemo(() => ({
    id: 'blinkPlugin',
    afterDatasetsDraw(chart) {
      const now = Date.now();
      const ctx = chart.ctx;
      const datasets = chart.data.datasets || [];
      datasets.forEach((ds, idx) => {
        const tokenId = ds.tokenId;
        if (!tokenId) return;
        const lastUpdate = blinkUpdatedRef.current.get(tokenId);
        if (!lastUpdate) return;
        const age = now - lastUpdate;
        const duration = 1800; // ms
        if (age > duration) return;
        const meta = chart.getDatasetMeta(idx);
        if (!meta || !meta.data || meta.data.length === 0) return;
        const lastIndex = ds.data.length - 1;
        if (lastIndex < 0 || !meta.data[lastIndex]) return;
        const { x, y } = meta.data[lastIndex].getProps(['x', 'y'], true);
        const t = 1 - age / duration; // 1 -> 0
        const radius = 6 + 6 * t;
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.75 * t;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = ds.borderColor || '#2563eb';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      });
    }
  }), []);

  // Platform-aware pan modifier key (Cmd on macOS, Ctrl elsewhere)
  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
  const panModifierKey = isMac ? 'meta' : 'ctrl';

  const BITQUERY_ENDPOINT = 'https://streaming.bitquery.io/eap';
  const BITQUERY_WS_ENDPOINT = 'wss://streaming.bitquery.io/eap';

  // Curated popular quote currencies (stablecoins + major assets)
  const popularQuotes = [
    { id: 'usdt', label: 'USDT' },
    { id: 'usdc', label: 'USDC' },
    { id: 'tusd', label: 'TUSD' },
    { id: 'usdd', label: 'USDD' },
    { id: 'usds', label: 'USDS' },
    { id: 'usd₮0', label: 'USD₮0' },
    { id: 'usd1', label: 'USD1' },
    { id: 'dai', label: 'DAI' },
    { id: 'busd', label: 'BUSD' },
    { id: 'bid:ethereum', label: 'ETH' },
    { id: 'bid:weth', label: 'WETH' },
    { id: 'bid:solana', label: 'SOL' },
    { id: 'bid:wsol', label: 'WSOL' },
    { id: 'bid:bitcoin', label: 'BTC' },
    { id: 'bid:wbtc', label: 'WBTC' },
  ];

  const fetchCurrencies = async (forceRefresh = false) => {
    try {
      setCurrenciesLoading(true);
      
      // If not forcing refresh and we have currencies, skip fetching
      if (!forceRefresh && currencies.length > 0) {
        console.log('Currencies already loaded, skipping fetch');
        setCurrenciesLoading(false);
        return;
      }
      const query = `{
        Trading {
          Pairs(orderBy: {descendingByField: "count"}, limit: {count: 100}) {
            count
            Currency {
              Id
              Name
              Symbol
            }
          }
        }
      }`;
      
      console.log('=== FETCHING CURRENCIES ===');
      console.log('Subscription:', query);
      console.log('Endpoint:', BITQUERY_ENDPOINT);
      console.log('Authorization:', `Bearer ${bitqueryToken ? bitqueryToken.substring(0, 10) + '...' : 'NO_TOKEN'}`);
      console.log('Request timestamp:', new Date().toISOString());
      
      const response = await axios.post(
        BITQUERY_ENDPOINT,
        { query },
        { headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${bitqueryToken}` } }
      );
      
      console.log('Response status:', response.status);
      console.log('Response headers:', response.headers);
      console.log('Raw response data:', response.data);
      
      const items = response?.data?.data?.Trading?.Pairs || [];
      const list = items
        .map((i) => i.Currency)
        .filter(Boolean)
        .map((c) => ({ id: c.Id, name: c.Name, symbol: c.Symbol }));
      
      console.log('Pairs fetched:', items.length);
      console.log('Currencies extracted:', list.length);
      console.log('Sample currencies:', list.slice(0, 5));
      console.log('All currencies:', list);
      console.log('=== CURRENCIES FETCH COMPLETE ===');
      
      // Store currencies in localStorage
      try {
        localStorage.setItem('bitquery_currencies', JSON.stringify(list));
        console.log('Currencies saved to localStorage');
      } catch (e) {
        console.error('Failed to save currencies to localStorage:', e);
      }
      
      setCurrencies(list);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to fetch currencies', e);
    } finally {
      setCurrenciesLoading(false);
    }
  };

  const checkPairExists = async (baseId, quoteId) => {
    try {
      console.log('Checking if pair exists:', { baseId, quoteId });
      
      const query = `
        {
  Trading {
    Pairs(
      where: {Interval: {Time: {Duration: {eq: 1}}}, Currency: {Id: {is: \"${baseId}\"}}, QuoteCurrency: {Id: {is: \"${quoteId}\"}}}
      limit: {count: 1}
      orderBy: {descending: Block_Time}
    ) {
      Block {
        Time
      }
    }
  }
}
      `;
      
      console.log('=== CHECKING PAIR EXISTS ===');
      console.log('Query:', query);
      console.log('Variables:', { baseId: `ID: ${baseId}`, quoteId: `ID: ${quoteId}` });
      
      const response = await axios.post(
        BITQUERY_ENDPOINT,
        { query, variables: {} },
        {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${bitqueryToken}`
          },
          timeout: 10000 // 10 second timeout for quick check
        }
      );

      console.log('Pair check response status:', response.status);
      
      if (response?.data?.errors?.length) {
        console.error('GraphQL Errors during pair check:', response.data.errors);
        return false;
      }

      const pairs = response.data.data?.Trading?.Pairs;
      const exists = pairs && pairs.length > 0;
      
      console.log('Pair exists check result:', exists);
      console.log('=== PAIR EXISTS CHECK COMPLETE ===');
      
      return exists;
    } catch (err) {
      console.error('Error checking if pair exists:', err);
      return false;
    }
  };

  const fetchBitcoinData = async () => {
    setLoading(true);
    setError(null);
    
    try {
      console.log('Fetching data for:', { baseId: `ID: ${baseId}`, quoteId: `ID: ${quoteId}` });
      
      const query = `
        {
  Trading {
    Pairs(
      where: {Interval: {Time: {Duration: {eq: 1}}}, Currency: {Id: {is: \"${baseId}\"}}, QuoteCurrency: {Id: {is: \"${quoteId}\"}}}
      limit: {count: 1000}
      orderBy: {descending: Block_Time}
    ) {
      Block {
        Time
      }
      Currency {
        Symbol
        Name
        Id
      }
      Market {
        Name
        NetworkBid
        Network
        Address
      }
      Price {
        IsQuotedInUsd
        Average {
          Mean
        }
      }
      QuoteCurrency {
        Id
        Symbol
        Name
      }
      QuoteToken {
        Symbol
        Name
        Id
        NetworkBid
        Network
        Did
        Address
      }
      Token {
        Symbol
        Id
        Address
        Name
        Id
        NetworkBid
      }
    }
  }
}
      `;
      
      console.log('=== FETCHING TRADING PAIRS ===');
      console.log('Query:', query);
      console.log('Variables:', { baseId: `ID: ${baseId}`, quoteId: `ID: ${quoteId}` });
      console.log('Endpoint:', BITQUERY_ENDPOINT);
      console.log('Authorization:', `Bearer ${bitqueryToken ? bitqueryToken.substring(0, 10) + '...' : 'NO_TOKEN'}`);
      console.log('Request timestamp:', new Date().toISOString());
      
      const response = await axios.post(
        BITQUERY_ENDPOINT,
        { query, variables: {} },
        {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${bitqueryToken}`
          },
          timeout: 30000 // 30 second timeout
        }
      );

      console.log('Response status:', response.status);
      console.log('Response headers:', response.headers);
      console.log('Raw response data:', response.data);

      if (response?.data?.errors?.length) {
        const message = response.data.errors.map(e => e.message).join(' | ');
        console.error('GraphQL Errors:', response.data.errors);
        setError(message || 'GraphQL returned errors');
        setBitcoinData([]);
        return;
      }

      if (response.data.data?.Trading?.Pairs) {
        const pairs = response.data.data.Trading.Pairs;
        console.log('Pairs fetched:', pairs.length);
        console.log('Sample pairs:', pairs.slice(0, 2));
        console.log('All pairs data:', pairs);
        console.log('=== TRADING PAIRS FETCH COMPLETE ===');
        setBitcoinData(pairs);
      } else {
        console.log('No pairs data in response:', response.data);
        console.log('Response structure:', Object.keys(response.data || {}));
        setError('No data received from API');
        setBitcoinData([]);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Error fetching data:', err);
      const apiMessage = err.response?.data?.errors?.[0]?.message;
      setError(apiMessage || err.message || 'Failed to fetch data');
      setBitcoinData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tokenValid) {
      if (currenciesApplied) {
        // Fetch chart data first
        fetchBitcoinData();
        // Fetch currencies only if not already loaded from localStorage
        if (currencies.length === 0) {
          setTimeout(() => {
            fetchCurrencies();
          }, 100);
        }
      } else {
        // If currencies not applied, fetch currencies only if not already loaded
        if (currencies.length === 0) {
          fetchCurrencies();
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenValid, currenciesApplied]);

  // Sync pending values when currencies are applied
  useEffect(() => {
    if (currenciesApplied) {
      setPendingBaseId(baseId);
      setPendingQuoteId(quoteId);
    }
  }, [currenciesApplied, baseId, quoteId]);

  // After chart data is ready the first time, apply default 15m time window
  useEffect(() => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (!appliedDefaultRangeRef.current && chart) {
      const fifteenMinutes = 15 * 60 * 1000;
      const now = Date.now();
      const futureExtension = Math.max(fifteenMinutes * 0.1, 2 * 60 * 1000); // 10% of range or 2 minutes
      chart.options.scales.x.min = now - fifteenMinutes;
      chart.options.scales.x.max = now + futureExtension;
      viewWindowRef.current.xMin = chart.options.scales.x.min;
      viewWindowRef.current.xMax = chart.options.scales.x.max;
      chart.update('none');
      appliedDefaultRangeRef.current = true;
    }
  });

  // Auto-follow newest data unless user pinned via pan/zoom
  useEffect(() => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (!chart || !followLive) return;
    
    // compute latest x across datasets
    const datasets = chart.data?.datasets || [];
    let latest = Number.NEGATIVE_INFINITY;
    datasets.forEach((ds) => {
      if (ds.data && ds.data.length) {
        const last = ds.data[ds.data.length - 1]?.x;
        if (typeof last === 'number' && last > latest) latest = last;
      }
    });
    if (!isFinite(latest)) return;
    
    // Use a fixed time window instead of expanding based on current view
    // This prevents the chart from continuously pulling in older data
    const fixedTimeWindow = 15 * 60 * 1000; // 15 minutes fixed window
    const min = latest - fixedTimeWindow;
    const futureExtension = 2 * 60 * 1000; // 2 minutes into future
    
    chart.options.scales.x.min = min;
    chart.options.scales.x.max = latest + futureExtension;
    viewWindowRef.current.xMin = min;
    viewWindowRef.current.xMax = latest + futureExtension;
    chart.update('none');
  }, [bitcoinData, followLive]);

  // Live subscription management
  const buildSubscriptionQuery = (cId, qId) => {
    const query = `subscription {
  Trading {
    Pairs(
      where: {Interval: {Time: {Duration: {eq: 1}}}, Currency: {Id: {is: \"${cId}\"}}, QuoteCurrency: {Id: {is: \"${qId}\"}}}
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
    
    console.log('=== WEBSOCKET SUBSCRIPTION ===');
    console.log('Query:', query);
    console.log('Variables:', { cId: `ID: ${cId}`, qId: `ID: ${qId}` });
    console.log('WebSocket endpoint:', BITQUERY_WS_ENDPOINT);
    console.log('Authorization:', `Bearer ${bitqueryToken ? bitqueryToken.substring(0, 10) + '...' : 'NO_TOKEN'}`);
    console.log('Subscription timestamp:', new Date().toISOString());
    
    return query;
  };



  const startLive = () => {
    try {
      // Ensure any existing connection is properly closed first
      if (wsClientRef.current) {
        stopLive();
        // Small delay to ensure proper cleanup
        setTimeout(() => {
          startLiveConnection();
        }, 100);
        return;
      }
      
      startLiveConnection();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to start live subscription', e);
      setLiveStatus('Error');
    }
  };

    const startLiveConnection = () => {
    try {
      console.log('=== STARTING WEBSOCKET CONNECTION ===');
      console.log('URL:', BITQUERY_WS_ENDPOINT);
      console.log('Base currency ID:', baseId);
      console.log('Quote currency ID:', quoteId);
      setLiveStatus('Connecting…');
      
      const client = createClient({ 
        url: `${BITQUERY_WS_ENDPOINT}?token=${bitqueryToken}`,
        retryAttempts: 5,
        retryWait: (retryCount) => Math.min(1000 * Math.pow(2, retryCount), 10000),
        shouldRetry: (errOrCloseEvent) => {
          // Retry on network errors, but not on authentication errors
          return errOrCloseEvent.code !== 4401 && errOrCloseEvent.code !== 4403;
        },
        lazyCloseTimeout: 10000,
        keepAlive: 10000
      });
      wsClientRef.current = client;

      console.log('WebSocket client created, attempting connection...');

      client.on('connected', () => {
        try {
          console.log('WebSocket connected successfully');
          setLiveStatus('Connected');
          // Reset reconnection counter on successful connection
          reconnectAttemptsRef.current = 0;
          lastKeepAliveRef.current = Date.now();
        } catch (e) {
          console.error('Error in connected handler:', e);
          setLiveStatus('Error');
        }
      });

      client.on('closed', (event) => {
        try {
          console.log('WebSocket connection closed:', event);
          setLiveStatus('Disconnected');
        } catch (e) {
          console.error('Error in closed handler:', e);
        }
      });

      client.on('error', (error) => {
        try {
          console.error('WebSocket connection error:', error);
          console.error('Error details:', {
            message: error.message,
            code: error.code,
            name: error.name,
            type: error.type,
            stack: error.stack
          });
          
          // Log the full error object to see all available properties
          console.error('Full error object:', JSON.stringify(error, Object.getOwnPropertyNames(error), 2));
          
          // Check if it's a CloseEvent
          if (error instanceof CloseEvent) {
            console.error('CloseEvent details:', {
              code: error.code,
              reason: error.reason,
              wasClean: error.wasClean,
              type: error.type
            });
          }
          
          setLiveStatus('Error');
        } catch (e) {
          console.error('Error in error handler:', e);
          setLiveStatus('Error');
        }
      });

            // Monitor for keep-alive messages and reconnect if needed
      // Start monitoring after initial connection delay
      setTimeout(() => {
        const keepAliveInterval = setInterval(() => {
          const now = Date.now();
          if (now - lastKeepAliveRef.current > 30000) { // 30 seconds without keep-alive
            console.log('No keep-alive received for 30 seconds, checking reconnection...');
            
            // Check if we haven't exceeded max reconnection attempts
            if (reconnectAttemptsRef.current < maxReconnectAttempts) {
              reconnectAttemptsRef.current += 1;
              console.log(`Reconnection attempt ${reconnectAttemptsRef.current}/${maxReconnectAttempts}`);
              stopLive();
              setTimeout(() => {
                if (isLive && !wsClientRef.current) {
                  console.log('Attempting reconnection after keep-alive timeout...');
                  startLive();
                }
              }, 5000); // Wait 5 seconds before reconnecting
            } else {
              console.log('Max reconnection attempts reached, stopping reconnection attempts');
              setLiveStatus('Max Reconnect Attempts Reached');
              setIsLive(false);
            }
          }
        }, 10000); // Check every 10 seconds

        // Store the interval for cleanup
        wsClientRef.current.keepAliveInterval = keepAliveInterval;
      }, 15000); // Start monitoring after 15 seconds

      unsubscribeRef.current = client.subscribe(
        { query: buildSubscriptionQuery(baseId, quoteId) },
        {
          next: (msg) => {
            try {
              console.log('WebSocket message received:', msg);
              
              // Update keep-alive timer for any message received
              lastKeepAliveRef.current = Date.now();
              
              // Check for GraphQL errors in the message
              if (msg.errors && msg.errors.length > 0) {
                console.error('GraphQL errors in subscription:', msg.errors);
                setLiveStatus('Error');
                return;
              }
              
              // Handle keep-alive messages
              if (msg.type === 'ka') {
                console.log('Received keep-alive message');
                return;
              }
              
              setLiveStatus('Live');
              const pairs = msg?.data?.Trading?.Pairs || [];
              if (!pairs.length) return;

              const touchedTokenIds = new Set();
              for (const p of pairs) {
                if (p?.Token?.Id) touchedTokenIds.add(p.Token.Id);
              }

              // mark tokenIds as recently updated
              const now = Date.now();
              touchedTokenIds.forEach((id) => blinkUpdatedRef.current.set(id, now));

              // merge and dedupe by tokenId + block time + market address
              setBitcoinData((prev) => {
                try {
                  const merged = prev.concat(pairs);
                  const seen = new Set();
                  const deduped = [];
                  for (let i = merged.length - 1; i >= 0; i -= 1) {
                    const p = merged[i];
                    const key = `${p?.Token?.Id || 'na'}|${p?.Block?.Time || 'na'}|${p?.Market?.Address || 'na'}`;
                    if (!seen.has(key)) {
                      seen.add(key);
                      deduped.push(p);
                    }
                  }
                  deduped.reverse();
                  const cap = 20000;
                  return deduped.length > cap ? deduped.slice(deduped.length - cap) : deduped;
                } catch (e) {
                  console.error('Error processing data:', e);
                  return prev;
                }
              });
            } catch (e) {
              console.error('Error in subscription next handler:', e);
              setLiveStatus('Error');
            }
          },
          error: (err) => {
            try {
              console.error('Subscription error:', err);
              setLiveStatus('Error');
              // Auto-retry on error if still in live mode
              if (isLive) {
                setTimeout(() => {
                  if (isLive) {
                    console.log('Retrying WebSocket connection...');
                    startLive();
                  }
                }, 5000);
              }
            } catch (e) {
              console.error('Error in subscription error handler:', e);
              setLiveStatus('Error');
            }
          },
          complete: () => {
            try {
              setLiveStatus('Disconnected');
            } catch (e) {
              console.error('Error in subscription complete handler:', e);
            }
          }
        }
      );
    } catch (e) {
      console.error('Failed to start live connection', e);
      setLiveStatus('Error');
    }
  };


  const stopLive = () => {
    try {
      setLiveStatus('Disconnecting...');
      
      // First, unsubscribe from the current subscription
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
      
      // Then properly dispose of the WebSocket client
      if (wsClientRef.current) {
        // Clear keep-alive interval
        if (wsClientRef.current.keepAliveInterval) {
          clearInterval(wsClientRef.current.keepAliveInterval);
        }
        // Close the WebSocket connection gracefully
        wsClientRef.current.dispose();
        wsClientRef.current = null;
      }
      
      setLiveStatus('Disconnected');
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to stop live subscription', e);
      setLiveStatus('Error');
    }
  };

  useEffect(() => {
    if (isLive && currenciesApplied) {
      stopLive();
      startLive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, quoteId, currenciesApplied]);

  useEffect(() => {
    if (isLive) startLive();
    else stopLive();
    return () => stopLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive]);

  // Cleanup on component unmount or page reload
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (wsClientRef.current) {
        // eslint-disable-next-line no-console
        console.log('Page unloading, cleaning up WebSocket connection...');
        stopLive();
      }
    };



    const handleVisibilityChange = () => {
      if (document.hidden && isLive) {
        // eslint-disable-next-line no-console
        console.log('Page hidden, pausing WebSocket connection...');
        stopLive();
      } else if (!document.hidden && isLive && !wsClientRef.current) {
        // eslint-disable-next-line no-console
        console.log('Page visible again, resuming WebSocket connection...');
        startLive();
      }
    };

    const handleGlobalError = (event) => {
      console.error('Global error caught:', event.error);
      // Prevent the error from showing in the UI
      event.preventDefault();
    };

    const handleUnhandledRejection = (event) => {
      console.error('Unhandled promise rejection:', event.reason);
      // Prevent the error from showing in the UI
      event.preventDefault();
    };

    // Add event listeners for page lifecycle events
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    // Cleanup function
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      stopLive();
    };
  }, [isLive]);

  const formatPrice = (price) => {
    if (!price && price !== 0) return 'N/A';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 6
    }).format(price);
  };

  // Build chart comparing prices by Token.Id over time
  const chartData = useMemo(() => {
    if (!bitcoinData || bitcoinData.length === 0) return null;

    const points = bitcoinData
      .filter((p) => p?.Token?.Id && p?.Price?.Average?.Mean && p?.Block?.Time)
      .map((p) => ({
        x: new Date(p.Block.Time).getTime(),
        y: Number(p.Price.Average.Mean),
        tokenId: p.Token.Id,
        tokenLabel: p.Token?.Symbol || p.Token?.Name || p.Token?.Id,
        tokenSymbol: p.Token?.Symbol || null,
        tokenName: p.Token?.Name || null,
        tokenAddress: p.Token?.Address || null,
        tokenNetworkBid: p.Token?.NetworkBid || null,
      }));

    if (points.length === 0) return null;

    // collect metadata per token
    const tokenIdToMeta = new Map();
    for (const pt of points) {
      if (!tokenIdToMeta.has(pt.tokenId)) {
        tokenIdToMeta.set(pt.tokenId, {
          tokenId: pt.tokenId,
          symbol: pt.tokenSymbol,
          name: pt.tokenName,
          address: pt.tokenAddress,
          networkBid: pt.tokenNetworkBid,
          label: pt.tokenLabel,
        });
      }
    }

    // group by Token.Id
    const tokenIdToSeries = new Map();
    for (const pt of points) {
      if (!tokenIdToSeries.has(pt.tokenId)) {
        tokenIdToSeries.set(pt.tokenId, { label: pt.tokenLabel, data: [] });
      }
      tokenIdToSeries.get(pt.tokenId).data.push({ x: pt.x, y: pt.y });
    }

    // sort each series by time
    const groupedEntries = Array.from(tokenIdToSeries.entries()).map(([tokenId, series]) => {
      series.data.sort((a, b) => a.x - b.x);
      return [tokenId, series];
    });

    const hueStep = 360 / Math.max(1, groupedEntries.length);
    const datasets = groupedEntries.map(([tokenId, { label, data }], idx) => {
      const color = `hsl(${Math.round(idx * hueStep)}, 70%, 45%)`;
      const borderColor = color;
      const backgroundColor = color.replace('45%', '60%');
      const shortId = tokenId.length > 14 ? tokenId.slice(0, 6) + '…' + tokenId.slice(-6) : tokenId;

      return {
        tokenId,
        label: `${label} (${shortId})`,
        data,
        parsing: false,
        borderColor,
        backgroundColor,
        tension: 0.1,
        spanGaps: true,
        pointRadius: 1.5,
        pointHoverRadius: 3,
        hitRadius: 6,
        borderWidth: 1.8,
      };
    });

    // compute dynamic y-domain across datasets
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const ds of datasets) {
      for (const { y } of ds.data) {
        if (typeof y === 'number') {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (!isFinite(minY) || !isFinite(maxY)) {
      minY = 0;
      maxY = 1;
    }
    const range = maxY - minY;
    const pad = range === 0 ? Math.max(1, maxY * 0.01) : range * 0.05;

    // build tokensMeta list aligned with dataset colors
    const tokensMeta = datasets.map((ds) => {
      const meta = tokenIdToMeta.get(ds.tokenId) || { tokenId: ds.tokenId };
      return {
        tokenId: meta.tokenId,
        symbol: meta.symbol,
        name: meta.name,
        address: meta.address,
        networkBid: meta.networkBid,
        label: meta.label || ds.label,
        color: ds.borderColor,
      };
    });

    return { labels: [], datasets, yDomain: { min: minY - pad, max: maxY + pad, range }, tokensMeta };
  }, [bitcoinData]);

  const chartOptions = useMemo(() => {
    if (!chartData) return {};
    const { yDomain } = chartData;

    const decimals = yDomain.range < 0.01 ? 6 : yDomain.range < 0.1 ? 5 : yDomain.range < 1 ? 4 : yDomain.range < 10 ? 3 : 2;

    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      normalized: true,
      parsing: false,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { position: 'bottom' },
        title: { display: true, text: `Price by Token (${baseId} vs ${quoteId})` },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const value = ctx.parsed.y;
              return `${ctx.dataset.label}: ${new Intl.NumberFormat('en-US', { minimumFractionDigits: Math.min(2, decimals), maximumFractionDigits: decimals }).format(value)}`;
            }
          }
        },
        decimation: {
          enabled: true,
          algorithm: 'lttb',
          samples: 500,
        },
        zoom: {
          limits: { x: { minRange: 60 * 1000 }, y: { minRange: yDomain.range * 0.02 } },
          pan: {
            enabled: true,
            mode: 'xy',
            modifierKey: panModifierKey,
            threshold: 8,
            speed: 10
          },
          zoom: {
            wheel: { enabled: true, speed: 0.05 },
            pinch: { enabled: true },
            drag: { enabled: true, borderColor: 'rgba(0,0,0,0.2)', backgroundColor: 'rgba(0,0,0,0.05)' },
            mode: 'xy'
          },
          onZoomComplete: ({ chart }) => {
            const scale = chart.scales.x;
            viewWindowRef.current.xMin = scale.min;
            viewWindowRef.current.xMax = scale.max;
            userPinnedRef.current = true;
            setFollowLive(false);
          },
          onPanComplete: ({ chart }) => {
            const scale = chart.scales.x;
            viewWindowRef.current.xMin = scale.min;
            viewWindowRef.current.xMax = scale.max;
            userPinnedRef.current = true;
            setFollowLive(false);
          }
        }
      },
      elements: { point: { radius: 1.5 }, line: { borderWidth: 1.8 } },
      scales: {
        x: {
          type: 'time',
          time: { unit: 'minute', tooltipFormat: 'PP p' },
          adapters: { date: {} },
          min: viewWindowRef.current.xMin,
          max: viewWindowRef.current.xMax,
          title: { display: true, text: 'Time' },
          ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 18 }
        },
        y: {
          title: { display: true, text: 'Price (quoted)' },
          min: yDomain.min,
          max: yDomain.max,
          ticks: { callback: (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: decimals }).format(value) }
        }
      }
    };
  }, [chartData, panModifierKey, baseId, quoteId]);

  const handleResetZoom = () => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (chart) chart.resetZoom();
    viewWindowRef.current.xMin = undefined;
    viewWindowRef.current.xMax = undefined;
    userPinnedRef.current = false;
    setFollowLive(true);
  };

  const handleQuickRange = (rangeMs) => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (!chart || !chartData) return;
    let latest = Number.NEGATIVE_INFINITY;
    for (const ds of chartData.datasets) {
      const arr = ds.data;
      if (arr && arr.length) {
        const last = arr[arr.length - 1].x;
        if (last > latest) latest = last;
      }
    }
    if (!isFinite(latest)) return;
    
    // Use fixed range without expanding
    const min = latest - rangeMs;
    const futureExtension = Math.min(rangeMs * 0.1, 2 * 60 * 1000); // 10% of range or 2 minutes max
    chart.options.scales.x.min = min;
    chart.options.scales.x.max = latest + futureExtension;
    viewWindowRef.current.xMin = min;
    viewWindowRef.current.xMax = latest + futureExtension;
    userPinnedRef.current = false;
    setFollowLive(true);
    chart.update('none');
  };

  const applySelection = async () => {
    try {
      console.log('Applying selection:', { pendingBaseId, pendingQuoteId });
      
      const wasLive = isLive;
      
      // 1. Stop WebSocket if running
      if (isLive) {
        console.log('Stopping WebSocket connection for currency change...');
        stopLive();
        setIsLive(false);
        // Small delay to ensure proper cleanup
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      
      // 2. Clear all previous data immediately
      console.log('Clearing all previous data...');
      setBitcoinData([]);
      setError(null);
      
      // 3. Apply the pending currency changes
      setBaseId(pendingBaseId);
      setQuoteId(pendingQuoteId);
      setCurrenciesApplied(true);
      
      // 4. Check if the pair exists by making a test API call
      console.log('Checking if currency pair exists...');
      const pairExists = await checkPairExists(pendingBaseId, pendingQuoteId);
      
      if (pairExists) {
        // 5. Fetch new data if pair exists
        console.log('Currency pair exists, fetching new data...');
        await fetchBitcoinData();
        
        // 6. Restart live connection if it was running before
        if (wasLive) {
          console.log('Restarting WebSocket connection for new currency pair...');
          setIsLive(true);
        }
      } else {
        // 7. Show error and default to Ethereum/USDT
        console.log('Currency pair does not exist, defaulting to Ethereum/USDT');
        setError(`Currency pair ${pendingBaseId}/${pendingQuoteId} does not exist. Defaulting to Ethereum/USDT.`);
        
        // Set default values
        setPendingBaseId('bid:ethereum');
        setPendingQuoteId('usdt');
        setBaseId('bid:ethereum');
        setQuoteId('usdt');
        
        // Fetch default pair data
        console.log('Fetching default Ethereum/USDT data...');
        await fetchBitcoinData();
        
        // Restart live connection if it was running before
        if (wasLive) {
          console.log('Restarting WebSocket connection for default pair...');
          setIsLive(true);
        }
      }
    } catch (error) {
      console.error('Error in applySelection:', error);
      setError(`Failed to apply selection: ${error.message}`);
      
      // Fallback to default pair on error
      console.log('Falling back to default Ethereum/USDT pair...');
      setPendingBaseId('bid:ethereum');
      setPendingQuoteId('usdt');
      setBaseId('bid:ethereum');
      setQuoteId('usdt');
      await fetchBitcoinData();
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <div className="App-header-inner">
          <div className="header-content">
            <div className="header-left">
              <h1>Price Comparison</h1>
              <p>Select base and quote, then explore or go live</p>
            </div>
            <div className="header-right">
              <a 
                href="https://github.com/buddies2705/price-comparison-chart" 
                target="_blank" 
                rel="noopener noreferrer"
                className="github-link"
                title="View source code on GitHub"
              >
                <span className="github-icon">📖</span>
                GitHub
              </a>
              {tokenValid && (
                <button 
                  className="change-token-button"
                  onClick={() => {
                    setTokenValid(false);
                    setBitqueryToken('');
                    localStorage.removeItem('bitquery_token');
                  }}
                  title="Change Bitquery API token"
                >
                  Change Token
                </button>
              )}
            </div>
          </div>
        </div>
      </header>
      
      <main className="App-main">
        {!tokenValid && (
          <div className="token-input-section">
            <h2>Enter Your Bitquery Token</h2>
            <p>You need a Bitquery API token to use this application. Get your token from <a href="https://bitquery.io/" target="_blank" rel="noopener noreferrer">bitquery.io</a></p>
            <div className="token-input-container">
              <input
                type="password"
                className="token-input"
                value={bitqueryToken}
                onChange={(e) => setBitqueryToken(e.target.value)}
                placeholder="Enter your Bitquery API token"
                title="Enter your Bitquery API token"
              />
              <button 
                className="refresh-button"
                onClick={() => {
                  if (bitqueryToken.trim()) {
                    // Save token to localStorage
                    localStorage.setItem('bitquery_token', bitqueryToken.trim());
                    setTokenValid(true);
                  }
                }}
                disabled={!bitqueryToken.trim()}
                title="Validate and use this token"
              >
                Use Token
              </button>
            </div>
          </div>
        )}
        
        {tokenValid && (
          <>
            <div className="selector-row">
          <div className="selector">
            <label className="selector-label">Currency (base)</label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input 
                list="currency-list" 
                className="select-input" 
                value={currenciesApplied ? (currencies.find(c => c.id === baseId)?.name || baseId) : (currencies.find(c => c.id === pendingBaseId)?.name || pendingBaseId)} 
                onChange={(e) => {
                  const selectedCurrency = currencies.find(c => c.name === e.target.value || c.symbol === e.target.value);
                  const newBaseId = selectedCurrency ? selectedCurrency.id : e.target.value;
                  setPendingBaseId(newBaseId);
                  setCurrenciesApplied(false);
                  
                  // Don't clear data or stop WebSocket until Apply is clicked
                  console.log('Base currency changed to:', newBaseId, '- waiting for Apply button');
                }} 
                placeholder="e.g., Bitcoin" 
              />
              <button 
                type="button" 
                className="refresh-button" 
                onClick={() => fetchCurrencies(true)}
                disabled={currenciesLoading}
                title="Refresh currency list"
                style={{ padding: '4px 8px', fontSize: '12px' }}
              >
                {currenciesLoading ? '...' : '🔄'}
              </button>
            </div>
            <datalist id="currency-list">
              {currencies.map((c) => {
                const displayName = c.name || c.symbol;
                const displayText = c.name && c.symbol ? `${c.name} (${c.symbol})` : displayName;
                return (
                  <option key={c.id} value={displayName}>{displayText}</option>
                );
              })}
            </datalist>
          </div>
          <div className="selector">
            <label className="selector-label">Quote currency</label>
            <input 
              list="quote-list" 
              className="select-input" 
              value={currenciesApplied ? (popularQuotes.find(q => q.id === quoteId)?.label || quoteId) : (popularQuotes.find(q => q.id === pendingQuoteId)?.label || pendingQuoteId)} 
              onChange={(e) => {
                const selectedQuote = popularQuotes.find(q => q.label === e.target.value);
                const selectedCurrency = currencies.find(c => c.symbol === e.target.value || c.name === e.target.value);
                const newQuoteId = selectedQuote ? selectedQuote.id : (selectedCurrency ? selectedCurrency.id : e.target.value);
                setPendingQuoteId(newQuoteId);
                setCurrenciesApplied(false);
                
                // Don't clear data or stop WebSocket until Apply is clicked
                console.log('Quote currency changed to:', newQuoteId, '- waiting for Apply button');
              }} 
              placeholder="e.g., USDT" 
            />
            <datalist id="quote-list">
              {popularQuotes.map((q) => (
                <option key={q.id} value={q.label}>{q.label}</option>
              ))}
              {currencies.map((c) => {
                const displayName = c.symbol || c.name;
                const displayText = c.name && c.symbol ? `${c.name} (${c.symbol})` : displayName;
                return (
                  <option key={`q-${c.id}`} value={displayName}>{displayText}</option>
                );
              })}
            </datalist>
            <div className="chips">
              {popularQuotes.map((q) => (
                <button 
                  key={q.id} 
                  type="button" 
                  className={`chip ${(currenciesApplied ? quoteId : pendingQuoteId) === q.id ? 'chip-active' : ''}`} 
                  onClick={() => {
                    setPendingQuoteId(q.id);
                    setCurrenciesApplied(false);
                    
                    // Don't clear data or stop WebSocket until Apply is clicked
                    console.log('Quote currency chip selected:', q.id, '- waiting for Apply button');
                  }}
                  title={`Select ${q.label} as quote currency`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          <div className="selector actions">
            <button 
              className="refresh-button" 
              onClick={applySelection} 
              disabled={loading || currenciesLoading || (baseId === pendingBaseId && quoteId === pendingQuoteId)}
              title="Apply the selected base and quote currencies to fetch new data"
            >
              Apply
            </button>
          </div>
        </div>

        <div className="controls">
          <button 
            onClick={fetchBitcoinData} 
            disabled={loading}
            className="refresh-button"
            title="Fetch the latest price data from the API"
          >
            {loading ? 'Loading...' : 'Refresh Data'}
          </button>
          <span style={{ marginLeft: 12 }} />
          <button 
            onClick={handleResetZoom} 
            className="refresh-button" 
            disabled={loading}
            title="Reset the chart zoom and pan to show all data"
          >
            Reset Zoom
          </button>
          <span style={{ marginLeft: 12 }} />
          <button 
            className="refresh-button" 
            onClick={() => setIsLive((v) => !v)} 
            disabled={loading}
            title={isLive ? "Stop real-time data streaming" : "Start real-time data streaming from WebSocket"}
          >
            <span className="button-icon">ℹ️</span>
            {isLive ? 'Stop Live' : 'Go Live'}
          </button>
          <span style={{ marginLeft: 12 }} />
          <button 
            className={`refresh-button ${followLive ? 'follow-on' : ''}`} 
            onClick={() => { setFollowLive((f) => !f); if (!followLive) userPinnedRef.current = false; }} 
            disabled={loading}
            title={followLive ? "Turn off auto-following new data points" : "Turn on auto-following to keep the chart focused on the latest data"}
          >
            <span className="button-icon">ℹ️</span>
            Follow: {followLive ? 'On' : 'Off'}
          </button>
          <span className="live-status">
            Status: {liveStatus}
            {isLive && liveStatus === 'Live' && <span className="live-indicator">●</span>}
          </span>
        </div>

        <div className="hint-box">
          <strong>How to explore:</strong> Wheel or drag to zoom • Pinch on trackpad • Hold <kbd>{isMac ? '⌘ Cmd' : 'Ctrl'}</kbd> and drag to pan • Click "Reset Zoom" to reset • Use "Go Live" to stream updates • Toggle "Follow" to auto-focus new data
        </div>

        <div className="btn-group">
          <span className="btn-group-label">Time range:</span>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(1 * 60 * 1000)}
            title="Show data from the last 1 minute"
          >
            1m
          </button>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(5 * 60 * 1000)}
            title="Show data from the last 5 minutes"
          >
            5m
          </button>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(15 * 60 * 1000)}
            title="Show data from the last 15 minutes"
          >
            15m
          </button>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(60 * 60 * 1000)}
            title="Show data from the last 1 hour"
          >
            1h
          </button>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(4 * 60 * 60 * 1000)}
            title="Show data from the last 4 hours"
          >
            4h
          </button>
          <button 
            className="range-button" 
            onClick={() => handleQuickRange(24 * 60 * 60 * 1000)}
            title="Show data from the last 24 hours"
          >
            24h
          </button>
          <button 
            className="range-button" 
            onClick={handleResetZoom}
            title="Show all available data"
          >
            All
          </button>
        </div>

        {error && (
          <div className="error-message">
            <h3>Error:</h3>
            <p>{error}</p>
          </div>
        )}

        {loading && (
          <div className="loading">
            <p>Fetching data...</p>
          </div>
        )}

        {!loading && !error && chartData && (
          <section className="chart-section">
            <h2>{`${baseId} vs ${quoteId}`} — Prices Over Time</h2>
            <div className="chart-container">
              <Line id="btc-price-chart" data={{ labels: chartData.labels, datasets: chartData.datasets }} options={chartOptions} plugins={[blinkPlugin]} />
            </div>
          </section>
        )}

        {!loading && !error && chartData && (
          <section className="token-section">
            <h2>Tokens in Chart</h2>
            <div className="token-table-wrap">
              <table className="token-table">
                <thead>
                  <tr>
                    <th>Color</th>
                    <th>Symbol / Name</th>
                    <th>Token ID</th>
                    <th>Address</th>
                    <th>Network ID</th>
                  </tr>
                </thead>
                <tbody>
                  {chartData.tokensMeta.map((t) => (
                    <tr key={t.tokenId}>
                      <td>
                        <span className="token-color-dot" style={{ backgroundColor: t.color }} />
                      </td>
                      <td className="token-cell-strong">{t.symbol || t.name || 'Unknown'}</td>
                      <td className="token-cell-mono">{t.tokenId}</td>
                      <td className="token-cell-mono token-ellipsis" title={t.address || ''}>{t.address || 'N/A'}</td>
                      <td className="token-cell-mono">{t.networkBid || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {!loading && !error && bitcoinData.length === 0 && (
          <div className="no-data">
            <p>No data available</p>
          </div>
        )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
