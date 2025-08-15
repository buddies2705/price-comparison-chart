export const formatPrice = (price) => {
  if (!price && price !== 0) return 'N/A';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 6
    }).format(price);
  } catch (e) {
    console.error('Error formatting price:', e);
    return price.toString();
  }
};

export const processChartData = (bitcoinData) => {
  if (!bitcoinData || bitcoinData.length === 0) return null;

  try {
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
        if (typeof y === 'number' && isFinite(y)) {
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
  } catch (e) {
    console.error('Error processing chart data:', e);
    return null;
  }
};

export const createChartOptions = (chartData, baseId, quoteId, panModifierKey, viewWindowRef, userPinnedRef, setFollowLive) => {
  if (!chartData) return {};
  const { yDomain } = chartData;

  try {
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
              try {
                const value = ctx.parsed.y;
                return `${ctx.dataset.label}: ${new Intl.NumberFormat('en-US', { minimumFractionDigits: Math.min(2, decimals), maximumFractionDigits: decimals }).format(value)}`;
              } catch (e) {
                console.error('Error in tooltip callback:', e);
                return `${ctx.dataset.label}: ${ctx.parsed.y}`;
              }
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
          ticks: { 
            callback: (value) => {
              try {
                return new Intl.NumberFormat('en-US', { maximumFractionDigits: decimals }).format(value);
              } catch (e) {
                console.error('Error formatting y-axis tick:', e);
                return value;
              }
            }
          }
        }
      }
    };
  } catch (e) {
    console.error('Error creating chart options:', e);
    return {};
  }
};

export const createBlinkPlugin = (blinkUpdatedRef) => ({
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
});
