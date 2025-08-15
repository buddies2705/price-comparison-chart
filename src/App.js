import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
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
import './App.css';

import TokenInput from './components/TokenInput';
import PriceChart from './components/PriceChart';
import CurrencySelector from './components/CurrencySelector';
import ChartControls from './components/ChartControls';
import TokenTable from './components/TokenTable';
import { processChartData, createChartOptions, createBlinkPlugin } from './utils/chartHelpers';
import { WebSocketService } from './utils/websocketService';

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
    try {
      const stored = localStorage.getItem('bitquery_currencies');
      if (stored) {
        const parsed = JSON.parse(stored);
        console.log('Loaded currencies from localStorage:', parsed.length);
        return parsed;
      }
    } catch (e) {
      console.error('Failed to parse stored currencies:', e);
    }
    return [];
  });
  const [currenciesLoading, setCurrenciesLoading] = useState(false);
  const [baseId, setBaseId] = useState('bid:eth');
  const [quoteId, setQuoteId] = useState('usdt');
  const [bitqueryToken, setBitqueryToken] = useState(() => {
    try {
      return localStorage.getItem('bitquery_token') || '';
    } catch (e) {
      console.error('Error reading token from localStorage:', e);
      return '';
    }
  });
  const [tokenValid, setTokenValid] = useState(() => {
    try {
      return !!localStorage.getItem('bitquery_token');
    } catch (e) {
      console.error('Error checking token validity:', e);
      return false;
    }
  });
  const [currenciesApplied, setCurrenciesApplied] = useState(true);
  const [pendingBaseId, setPendingBaseId] = useState('bid:eth');
  const [pendingQuoteId, setPendingQuoteId] = useState('usdt');
  const [isChangingPair, setIsChangingPair] = useState(false);

  const wsServiceRef = useRef(null);
  const viewWindowRef = useRef({ xMin: undefined, xMax: undefined });
  const userPinnedRef = useRef(false);
  const blinkUpdatedRef = useRef(new Map());
  const appliedDefaultRangeRef = useRef(false);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
  const panModifierKey = isMac ? 'meta' : 'ctrl';

  const BITQUERY_ENDPOINT = 'https://streaming.bitquery.io/eap';
  const BITQUERY_WS_ENDPOINT = 'wss://streaming.bitquery.io/eap';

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
    { id: 'bid:eth', label: 'ETH' },
    { id: 'bid:solana', label: 'SOL' },
    { id: 'bid:bitcoin', label: 'BTC' }
  ];

  const fetchCurrencies = async (forceRefresh = false) => {
    try {
      setCurrenciesLoading(true);
      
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
      
      const response = await axios.post(
        BITQUERY_ENDPOINT,
        { query },
        { headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${bitqueryToken}` } }
      );
      
      const items = response?.data?.data?.Trading?.Pairs || [];
      const list = items
        .map((i) => i.Currency)
        .filter(Boolean)
        .map((c) => ({ id: c.Id, name: c.Name, symbol: c.Symbol }));
      
      try {
        localStorage.setItem('bitquery_currencies', JSON.stringify(list));
        console.log('Currencies saved to localStorage');
      } catch (e) {
        console.error('Failed to save currencies to localStorage:', e);
      }
      
      setCurrencies(list);
    } catch (e) {
      console.error('Failed to fetch currencies', e);
    } finally {
      setCurrenciesLoading(false);
    }
  };

  const fetchBitcoinData = async () => {
    if (!bitqueryToken.trim()) {
      setError('No API token provided');
      return;
    }

    setLoading(true);
    setError(null);
    
    try {
      console.log('Fetching data for:', { baseId, quoteId });
      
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
      
      const response = await axios.post(
        BITQUERY_ENDPOINT,
        { query, variables: {} },
        {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${bitqueryToken}`
          },
          timeout: 30000
        }
      );

      if (response?.data?.errors?.length) {
        const message = response.data.errors.map(e => e.message).join(' | ');
        setError(message || 'GraphQL returned errors');
        setBitcoinData([]);
        return;
      }

      if (response.data.data?.Trading?.Pairs) {
        const pairs = response.data.data.Trading.Pairs;
        setBitcoinData(pairs);
      } else {
        setError('No data received from API');
        setBitcoinData([]);
      }
    } catch (err) {
      console.error('Error fetching data:', err);
      let errorMessage = 'Failed to fetch data';
      
      if (err.response?.status === 401) {
        errorMessage = 'Invalid API token. Please check your Bitquery token.';
      } else if (err.response?.status === 403) {
        errorMessage = 'Access denied. Please check your API permissions.';
      } else if (err.code === 'ECONNABORTED') {
        errorMessage = 'Request timed out. Please try again.';
      } else if (err.response?.data?.errors?.[0]?.message) {
        errorMessage = err.response.data.errors[0].message;
      } else if (err.message) {
        errorMessage = err.message;
      }
      
      setError(errorMessage);
      setBitcoinData([]);
    } finally {
      setLoading(false);
    }
  };

  const startLive = () => {
    if (!wsServiceRef.current) {
      wsServiceRef.current = new WebSocketService(BITQUERY_WS_ENDPOINT, bitqueryToken);
    }
    
    wsServiceRef.current.connect(baseId, quoteId, {
      onStatusChange: setLiveStatus,
      onData: (pairs) => {
        if (isChangingPair) {
          console.log('Skipping WebSocket data update - changing currency pairs');
          return;
        }
        
        const touchedTokenIds = new Set();
        for (const p of pairs) {
          if (p?.Token?.Id) touchedTokenIds.add(p.Token.Id);
        }

        const now = Date.now();
        touchedTokenIds.forEach((id) => blinkUpdatedRef.current.set(id, now));

        setBitcoinData((prev) => {
          try {
            const currentPairs = pairs.filter(p => 
              p?.Currency?.Id === baseId && p?.QuoteCurrency?.Id === quoteId
            );
            
            if (currentPairs.length === 0) {
              return prev;
            }
            
            const merged = prev.concat(currentPairs);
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
      },
      onReconnect: () => {
        if (isLive) {
          startLive();
        }
      }
    });
  };

  const stopLive = () => {
    if (wsServiceRef.current) {
      wsServiceRef.current.disconnect();
    }
    setLiveStatus('Disconnected');
  };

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
    
    const min = latest - rangeMs;
    const futureExtension = Math.min(rangeMs * 0.1, 2 * 60 * 1000);
    chart.options.scales.x.min = min;
    chart.options.scales.x.max = latest + futureExtension;
    viewWindowRef.current.xMin = min;
    viewWindowRef.current.xMax = latest + futureExtension;
    userPinnedRef.current = false;
    setFollowLive(true);
    chart.update('none');
  };

  useEffect(() => {
    if (tokenValid) {
      if (currenciesApplied) {
        fetchBitcoinData();
        if (currencies.length === 0) {
          setTimeout(() => {
            fetchCurrencies();
          }, 100);
        }
      } else {
        if (currencies.length === 0) {
          fetchCurrencies();
        }
      }
    }
  }, [tokenValid, currenciesApplied]);

  useEffect(() => {
    if (currenciesApplied) {
      setPendingBaseId(baseId);
      setPendingQuoteId(quoteId);
    }
  }, [currenciesApplied, baseId, quoteId]);

  useEffect(() => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (!appliedDefaultRangeRef.current && chart) {
      const fifteenMinutes = 15 * 60 * 1000;
      const now = Date.now();
      const futureExtension = Math.max(fifteenMinutes * 0.1, 2 * 60 * 1000);
      chart.options.scales.x.min = now - fifteenMinutes;
      chart.options.scales.x.max = now + futureExtension;
      viewWindowRef.current.xMin = chart.options.scales.x.min;
      viewWindowRef.current.xMax = chart.options.scales.x.max;
      chart.update('none');
      appliedDefaultRangeRef.current = true;
    }
  });

  useEffect(() => {
    const chart = ChartJS.getChart('btc-price-chart');
    if (!chart || !followLive) return;
    
    const datasets = chart.data?.datasets || [];
    let latest = Number.NEGATIVE_INFINITY;
    datasets.forEach((ds) => {
      if (ds.data && ds.data.length) {
        const last = ds.data[ds.data.length - 1]?.x;
        if (typeof last === 'number' && last > latest) latest = last;
      }
    });
    if (!isFinite(latest)) return;
    
    const fixedTimeWindow = 15 * 60 * 1000;
    const min = latest - fixedTimeWindow;
    const futureExtension = 2 * 60 * 1000;
    
    chart.options.scales.x.min = min;
    chart.options.scales.x.max = latest + futureExtension;
    viewWindowRef.current.xMin = min;
    viewWindowRef.current.xMax = latest + futureExtension;
    chart.update('none');
  }, [bitcoinData, followLive]);

  useEffect(() => {
    if (isLive && currenciesApplied) {
      stopLive();
      startLive();
    }
  }, [baseId, quoteId, currenciesApplied]);

  useEffect(() => {
    if (isLive) startLive();
    else stopLive();
    return () => stopLive();
  }, [isLive]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (wsServiceRef.current) {
        console.log('Page unloading, cleaning up WebSocket connection...');
        stopLive();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden && isLive) {
        console.log('Page hidden, pausing WebSocket connection...');
        stopLive();
      } else if (!document.hidden && isLive && !wsServiceRef.current?.isConnected()) {
        console.log('Page visible again, resuming WebSocket connection...');
        startLive();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopLive();
    };
  }, [isLive]);

  const chartData = useMemo(() => {
    return processChartData(bitcoinData);
  }, [bitcoinData]);

  const chartOptions = useMemo(() => {
    return createChartOptions(chartData, baseId, quoteId, panModifierKey, viewWindowRef, userPinnedRef, setFollowLive);
  }, [chartData, baseId, quoteId, panModifierKey]);

  const blinkPlugin = useMemo(() => {
    return createBlinkPlugin(blinkUpdatedRef);
  }, []);

  const handleTokenSubmit = () => {
    try {
      if (bitqueryToken.trim()) {
        localStorage.setItem('bitquery_token', bitqueryToken.trim());
        setTokenValid(true);
      }
    } catch (e) {
      console.error('Error saving token to localStorage:', e);
      setError('Failed to save token. Please try again.');
    }
  };

  const handleChangeToken = () => {
    try {
      setTokenValid(false);
      setBitqueryToken('');
      localStorage.removeItem('bitquery_token');
      setBitcoinData([]);
      setError(null);
      stopLive();
    } catch (e) {
      console.error('Error clearing token:', e);
    }
  };

  const handleApplySelection = () => {
    setIsChangingPair(true);
    const wasLive = isLive;
    
    if (isLive) {
      stopLive();
      setIsLive(false);
    }
    
    setBitcoinData([]);
    setError(null);
    
    const chart = ChartJS.getChart('btc-price-chart');
    if (chart) {
      chart.data.datasets = [];
      chart.data.labels = [];
      chart.update('none');
    }
    
    viewWindowRef.current.xMin = undefined;
    viewWindowRef.current.xMax = undefined;
    userPinnedRef.current = false;
    appliedDefaultRangeRef.current = false;
    
    setBaseId(pendingBaseId);
    setQuoteId(pendingQuoteId);
    setCurrenciesApplied(true);
    
    if (wasLive) {
      setTimeout(() => {
        setIsLive(true);
      }, 500);
    }
    
    setIsChangingPair(false);
  };

  return (
    <div className="App">
      <header className="App-header">
        <div className="App-header-inner">
          <div className="header-content">
            <div className="header-left">
              <h1>Price Comparison (Full Version)</h1>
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
                  onClick={handleChangeToken}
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
        {!tokenValid ? (
          <TokenInput 
            bitqueryToken={bitqueryToken}
            setBitqueryToken={setBitqueryToken}
            onTokenSubmit={handleTokenSubmit}
            error={error}
          />
        ) : (
          <>
            <CurrencySelector 
              currencies={currencies}
              currenciesLoading={currenciesLoading}
              baseId={baseId}
              quoteId={quoteId}
              pendingBaseId={pendingBaseId}
              pendingQuoteId={pendingQuoteId}
              setPendingBaseId={setPendingBaseId}
              setPendingQuoteId={setPendingQuoteId}
              setCurrenciesApplied={handleApplySelection}
              fetchCurrencies={fetchCurrencies}
              popularQuotes={popularQuotes}
            />

            <ChartControls 
              loading={loading}
              isLive={isLive}
              setIsLive={setIsLive}
              followLive={followLive}
              setFollowLive={setFollowLive}
              liveStatus={liveStatus}
              fetchBitcoinData={fetchBitcoinData}
              handleResetZoom={handleResetZoom}
              handleQuickRange={handleQuickRange}
              isMac={isMac}
            />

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
              <PriceChart 
                chartData={chartData}
                chartOptions={chartOptions}
                baseId={baseId}
                quoteId={quoteId}
                blinkPlugin={blinkPlugin}
              />
            )}

            {!loading && !error && chartData && (
              <TokenTable chartData={chartData} />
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
