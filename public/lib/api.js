export async function fetchCandles() {
  const response = await fetch('/api/candles');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }
  const payload = await response.json();
  return Array.isArray(payload.candles) ? payload.candles : [];
}

export async function fetchTrades() {
  const response = await fetch('/api/trades');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }
  const payload = await response.json();
  return Array.isArray(payload.trades) ? payload.trades : [];
}

export async function fetchIndicators() {
  const response = await fetch('/api/indicators');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }
  const payload = await response.json();
  return Array.isArray(payload.indicators) ? payload.indicators : [];
}

export async function fetchPnl() {
  const response = await fetch('/api/pnl');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }
  const payload = await response.json();
  return {
    series: Array.isArray(payload.pnl) ? payload.pnl : [],
    metrics: payload.metrics || {},
  };
}

export async function fetchParams() {
  const response = await fetch('/api/params');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }
  const payload = await response.json();
  return Array.isArray(payload.params) ? payload.params : [];
}
