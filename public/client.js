const smaInput = document.getElementById('sma-input');
const windowInput = document.getElementById('window-input');
const applySmaBtn = document.getElementById('apply-sma');
const statusEl = document.getElementById('status');
const priceChartEl = document.getElementById('price-chart');
const indicatorChartEl = document.getElementById('indicator-chart');

const baseChartOptions = {
  layout: {
    background: { color: '#0f172a' },
    textColor: '#cbd5f5',
  },
  grid: {
    horzLines: { color: '#1e293b' },
    vertLines: { color: '#1e293b' },
  },
  crosshair: {
    mode: LightweightCharts.CrosshairMode.Normal,
  },
};

const baseTimeScale = {
  borderVisible: false,
  secondsVisible: false,
  timeVisible: true,
};

const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const formatTimeLabel = (time) => {
  const date = new Date(time * 1000);
  return timeFormatter.format(date).replace(',', '');
};

const priceChart = LightweightCharts.createChart(priceChartEl, {
  ...baseChartOptions,
  timeScale: {
    ...baseTimeScale,
    visible: false,
  },
  rightPriceScale: {
    borderVisible: false,
    visible: true,
  },
  leftPriceScale: {
    borderVisible: false,
    visible: false,
  },
});

const indicatorChart = LightweightCharts.createChart(indicatorChartEl, {
  ...baseChartOptions,
  timeScale: {
    ...baseTimeScale,
    visible: true,
    tickMarkFormatter: formatTimeLabel,
  },
  rightPriceScale: {
    borderVisible: false,
    visible: true,
    textColor: '#f8fafc',
  },
  leftPriceScale: {
    borderVisible: false,
    visible: false,
  },
});

const candleSeries = priceChart.addCandlestickSeries({
  upColor: '#22d3ee',
  downColor: '#ef4444',
  wickUpColor: '#22d3ee',
  wickDownColor: '#ef4444',
  borderVisible: false,
});

const smaSeries = priceChart.addLineSeries({
  color: '#facc15',
  lineWidth: 2,
  priceLineVisible: false,
  lastValueVisible: true,
  crosshairMarkerVisible: false,
});

const indicatorSeries = indicatorChart.addLineSeries({
  color: '#f43f5e',
  lineWidth: 2,
  priceLineVisible: false,
  lastValueVisible: true,
  priceFormat: {
    type: 'custom',
    minMove: 0.01,
    formatter: (value) => value.toFixed(2),
  },
});

indicatorSeries.createPriceLine({
  price: 0,
  color: '#64748b',
  lineWidth: 1,
  lineStyle: LightweightCharts.LineStyle.Dotted,
  axisLabelVisible: true,
  title: '0σ',
});

[3, 4].forEach((level) => {
  indicatorSeries.createPriceLine({
    price: level,
    color: level === 3 ? '#fbbf24' : '#f87171',
    lineWidth: 1,
    lineStyle: LightweightCharts.LineStyle.Dashed,
    axisLabelVisible: true,
    title: `${level}σ`,
  });
});

linkTimeScales(priceChart, indicatorChart);

const DEFAULT_SMA_PERIOD = 50;
const DEFAULT_WINDOW = 500;

let allCandles = [];
let allTrades = [];
let currentSmaPeriod =
  sanitizePeriod(Number(smaInput.value)) || DEFAULT_SMA_PERIOD;
let currentWindowSize =
  sanitizeWindow(Number(windowInput.value)) || DEFAULT_WINDOW;

smaInput.value = currentSmaPeriod;
windowInput.value = currentWindowSize;

async function fetchCandles() {
  const response = await fetch('/api/candles');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }

  const payload = await response.json();
  return Array.isArray(payload.candles) ? payload.candles : [];
}

async function fetchTrades() {
  const response = await fetch('/api/trades');
  if (!response.ok) {
    throw new Error(`API responded with ${response.status}`);
  }

  const payload = await response.json();
  return Array.isArray(payload.trades) ? payload.trades : [];
}

function renderCandles(candles) {
  candleSeries.setData(
    candles.map((candle) => ({
      time: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    })),
  );

  priceChart.timeScale().fitContent();
  indicatorChart.timeScale().fitContent();
}

function renderTrades(trades) {
  if (!Array.isArray(trades) || !trades.length) {
    candleSeries.setMarkers([]);
    return;
  }

  const markers = trades.flatMap((trade, index) => {
    const entryMarker = {
      time: trade.openTime,
      position: 'belowBar',
      color: '#38bdf8',
      shape: 'arrowUp',
      text: `Buy ${formatPrice(trade.openPrice)}`,
      id: `entry-${trade.id ?? index}`,
    };

    const exitMarker = {
      time: trade.closeTime,
      position: 'aboveBar',
      color: trade.profit >= 0 ? '#22c55e' : '#ef4444',
      shape: 'circle',
      text: `${trade.profit >= 0 ? '+' : ''}${formatProfit(trade.profit)}`,
      id: `exit-${trade.id ?? index}`,
    };

    return [entryMarker, exitMarker];
  });

  candleSeries.setMarkers(markers);
}

function applySettings() {
  const period = sanitizePeriod(Number(smaInput.value));
  if (!period) {
    setStatus('Enter SMA period greater than zero.', true);
    return;
  }

  const windowSize = sanitizeWindow(Number(windowInput.value));
  if (!windowSize) {
    setStatus('Enter Z-score window (at least 10).', true);
    return;
  }

  if (!allCandles.length) {
    setStatus('Load candles first.', true);
    return;
  }

  if (period > allCandles.length) {
    setStatus('Not enough candles for that period.', true);
    return;
  }

  const { sma, zScore } = calculateSmaAndZScore(
    allCandles,
    period,
    windowSize,
  );

  currentSmaPeriod = period;
  currentWindowSize = windowSize;
  smaInput.value = period;
  windowInput.value = windowSize;

  smaSeries.setData(sma);
  indicatorSeries.setData(zScore);
  setStatus('');
}

function calculateSmaAndZScore(candles, period, windowSize) {
  const sma = [];
  const zScore = candles.map((candle) => ({
    time: candle.time,
    value: null,
  }));

  const window = [];
  let windowSum = 0;
  let windowSumSquares = 0;
  let rollingSum = 0;

  for (let i = 0; i < candles.length; i += 1) {
    const price = candles[i].low; // считаем отклонение и SMA от low
    rollingSum += price;

    if (i >= period) {
      rollingSum -= candles[i - period].low;
    }

    if (i >= period - 1) {
      const avg = rollingSum / period;
      const diff = Math.max(0, avg - price);
      const deviationPct = avg !== 0 ? (diff / avg) * 100 : 0;

      sma.push({
        time: candles[i].time,
        value: avg,
      });

      let value = 0;
      if (deviationPct > 0) {
        if (window.length >= 2) {
          const mean = windowSum / window.length;
          const variance = Math.max(
            windowSumSquares / window.length - mean * mean,
            0,
          );
          const stdDev = variance > 0 ? Math.sqrt(variance) : 0;
          value = stdDev > 0 ? (deviationPct - mean) / stdDev : 0;
        }

        window.push(deviationPct);
        windowSum += deviationPct;
        windowSumSquares += deviationPct * deviationPct;

        if (window.length > windowSize) {
          const removed = window.shift();
          windowSum -= removed;
          windowSumSquares -= removed * removed;
        }
      }

      zScore[i].value = deviationPct > 0 ? value : 0;
    }
  }

  return { sma, zScore };
}

async function bootstrap() {
  setStatus('Loading data...');
  toggleControls(true);

  try {
    const [candles, trades] = await Promise.all([
      fetchCandles(),
      fetchTrades(),
    ]);
    allCandles = candles;
    allTrades = trades;
    renderCandles(allCandles);
    renderTrades(allTrades);
    applySettings();
  } catch (error) {
    console.error(error);
    setStatus('Failed to load data.', true);
  } finally {
    toggleControls(false);
  }
}

function sanitizePeriod(value) {
  if (!Number.isFinite(value) || value < 1) {
    return null;
  }

  return Math.floor(value);
}

function sanitizeWindow(value) {
  if (!Number.isFinite(value) || value < 10) {
    return null;
  }

  return Math.floor(value);
}

function formatPrice(value) {
  return Number(value).toFixed(2);
}

function formatProfit(value) {
  if (!Number.isFinite(value)) {
    return '0.00';
  }
  return value.toFixed(2);
}

function toggleControls(disabled) {
  smaInput.disabled = disabled;
  windowInput.disabled = disabled;
  applySmaBtn.disabled = disabled;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', Boolean(isError));
}

function resizeCharts() {
  priceChart.applyOptions({
    width: priceChartEl.clientWidth,
    height: priceChartEl.clientHeight,
  });

  indicatorChart.applyOptions({
    width: indicatorChartEl.clientWidth,
    height: indicatorChartEl.clientHeight,
  });
}

function linkTimeScales(chartA, chartB) {
  let updatingFromA = false;
  let updatingFromB = false;

  chartA.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (!range || updatingFromB) {
      return;
    }
    updatingFromA = true;
    chartB.timeScale().setVisibleLogicalRange(range);
    updatingFromA = false;
  });

  chartB.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (!range || updatingFromA) {
      return;
    }
    updatingFromB = true;
    chartA.timeScale().setVisibleLogicalRange(range);
    updatingFromB = false;
  });
}

window.addEventListener('resize', resizeCharts);
resizeCharts();

applySmaBtn.addEventListener('click', () => applySettings());
smaInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    applySettings();
  }
});
windowInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    applySettings();
  }
});

bootstrap();
