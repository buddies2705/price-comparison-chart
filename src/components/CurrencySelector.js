import React from 'react';

function CurrencySelector({ 
  currencies, 
  currenciesLoading, 
  baseId, 
  quoteId, 
  pendingBaseId, 
  pendingQuoteId, 
  setPendingBaseId, 
  setPendingQuoteId, 
  setCurrenciesApplied, 
  fetchCurrencies,
  popularQuotes 
}) {
  return (
    <div className="selector-row">
      <div className="selector">
        <label className="selector-label">Currency (base)</label>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input 
            list="currency-list" 
            className="select-input" 
            value={currencies.find(c => c.id === pendingBaseId)?.name || pendingBaseId} 
            onChange={(e) => {
              const selectedCurrency = currencies.find(c => c.name === e.target.value || c.symbol === e.target.value);
              const newBaseId = selectedCurrency ? selectedCurrency.id : e.target.value;
              setPendingBaseId(newBaseId);
              setCurrenciesApplied(false);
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
          value={popularQuotes.find(q => q.id === pendingQuoteId)?.label || pendingQuoteId} 
          onChange={(e) => {
            const selectedQuote = popularQuotes.find(q => q.label === e.target.value);
            const selectedCurrency = currencies.find(c => c.symbol === e.target.value || c.name === e.target.value);
            const newQuoteId = selectedQuote ? selectedQuote.id : (selectedCurrency ? selectedCurrency.id : e.target.value);
            setPendingQuoteId(newQuoteId);
            setCurrenciesApplied(false);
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
              className={`chip ${pendingQuoteId === q.id ? 'chip-active' : ''}`} 
              onClick={() => {
                setPendingQuoteId(q.id);
                setCurrenciesApplied(false);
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
          onClick={() => setCurrenciesApplied(true)} 
          disabled={currenciesLoading || (baseId === pendingBaseId && quoteId === pendingQuoteId)}
          title="Apply the selected base and quote currencies to fetch new data"
        >
          Apply
        </button>
      </div>
    </div>
  );
}

export default CurrencySelector;
