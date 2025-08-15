import React from 'react';

function TokenInput({ bitqueryToken, setBitqueryToken, onTokenSubmit, error }) {
  return (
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
          onClick={onTokenSubmit}
          disabled={!bitqueryToken.trim()}
          title="Validate and use this token"
        >
          Use Token
        </button>
      </div>
      {error && (
        <div className="error-message">
          <p>{error}</p>
        </div>
      )}
    </div>
  );
}

export default TokenInput;
