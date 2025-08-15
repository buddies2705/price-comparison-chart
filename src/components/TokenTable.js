import React from 'react';

function TokenTable({ chartData }) {
  if (!chartData || !chartData.tokensMeta) return null;

  return (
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
  );
}

export default TokenTable;
