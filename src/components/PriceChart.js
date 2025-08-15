import React from 'react';
import { Line } from 'react-chartjs-2';

function PriceChart({ chartData, chartOptions, baseId, quoteId, blinkPlugin }) {
  if (!chartData) return null;

  return (
    <section className="chart-section">
      <h2>{`${baseId} vs ${quoteId}`} — Prices Over Time</h2>
      <div className="chart-container">
        <Line 
          key={`${baseId}-${quoteId}`}
          id="btc-price-chart" 
          data={{ labels: chartData.labels, datasets: chartData.datasets }} 
          options={chartOptions} 
          plugins={blinkPlugin ? [blinkPlugin] : []}
        />
      </div>
    </section>
  );
}

export default PriceChart;
