import React from 'react';

function ChartControls({ 
  loading, 
  isLive, 
  setIsLive, 
  followLive, 
  setFollowLive, 
  liveStatus, 
  fetchBitcoinData, 
  handleResetZoom, 
  handleQuickRange,
  isMac 
}) {
  return (
    <>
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
          onClick={() => { setFollowLive((f) => !f); }} 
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
    </>
  );
}

export default ChartControls;
