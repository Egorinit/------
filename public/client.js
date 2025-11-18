import { fetchCandles, fetchTrades } from './lib/api.js';
import { calculateIndicators } from './lib/indicators.js';

const smaInput = document.getElementById('sma-input');
const hvInput = document.getElementById('hv-input');
const windowInput = document.getElementById('window-input');
const measureToggleBtn = document.getElementById('measure-toggle');
const prevTradeBtn = document.getElementById('prev-trade');
const nextTradeBtn = document.getElementById('next-trade');
const gotoDateInput = document.getElementById('goto-date');
const gotoDateBtn = document.getElementById('goto-date-btn');
const statusEl = document.getElementById('status');
const priceChartEl = document.getElementById('price-chart');
const hvChartEl = document.getElementById('hv-chart');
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

const hvChart = LightweightCharts.createChart(hvChartEl, {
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

const hvSeries = hvChart.addLineSeries({
  color: '#60a5fa',
  lineWidth: 2,
  priceLineVisible: false,
  lastValueVisible: true,
  priceFormat: {
    type: 'custom',
    minMove: 0.01,
    formatter: (value) => value.toFixed(2),
  },
});

hvSeries.createPriceLine({
  price: 0,
  color: '#64748b',
  lineWidth: 1,
  lineStyle: LightweightCharts.LineStyle.Dotted,
  axisLabelVisible: true,
  title: '0σ',
});

[3, 4].forEach((level) => {
  hvSeries.createPriceLine({
    price: level,
    color: level === 3 ? '#fbbf24' : '#f87171',
    lineWidth: 1,
    lineStyle: LightweightCharts.LineStyle.Dashed,
    axisLabelVisible: true,
    title: `${level}σ`,
  });
});

linkTimeScales(priceChart, indicatorChart);
linkTimeScales(priceChart, hvChart);
linkTimeScales(hvChart, indicatorChart);

const DEFAULT_SMA_PERIOD = 50;
const DEFAULT_WINDOW = 500;
const DEFAULT_HV_PERIOD = 50;

let allCandles = [];
let allTrades = [];
let currentSmaPeriod =
  sanitizePeriod(Number(smaInput.value)) || DEFAULT_SMA_PERIOD;
let currentHvPeriod = sanitizePeriod(Number(hvInput.value)) || DEFAULT_HV_PERIOD;
let currentWindowSize =
  sanitizeWindow(Number(windowInput.value)) || DEFAULT_WINDOW;
let currentTradeIndex = -1;

smaInput.value = currentSmaPeriod;
hvInput.value = currentHvPeriod;
windowInput.value = currentWindowSize;

const measurementOverlay = createMeasureOverlay();
priceChartEl.appendChild(measurementOverlay.container);
let measureEnabled = false;
let measureState = null;
let isDrawing = false;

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
  hvChart.timeScale().fitContent();
  indicatorChart.timeScale().fitContent();
}

function renderTrades(trades) {
  if (!Array.isArray(trades) || !trades.length) {
    candleSeries.setMarkers([]);
    currentTradeIndex = -1;
    return;
  }
  currentTradeIndex = 0;

  const markers = trades.flatMap((trade, index) => {
    const orderTag = formatOrderTag(trade.orderId);
    const exitTag = formatOrderTag(trade.exitOrderId);
    const exitType = (trade.exitType || '').toUpperCase();
    const exitMeta =
      {
        TP: { color: '#22c55e', shape: 'circle' },
        SL: { color: '#ef4444', shape: 'circle' },
        MARKET: { color: '#cbd5f5', shape: 'circle' },
      }[exitType] || {
        color: trade.profit >= 0 ? '#22c55e' : '#ef4444',
        shape: 'circle',
      };

    const profitText =
      trade.profit != null && Number.isFinite(trade.profit)
        ? `${trade.profit >= 0 ? '+' : ''}${formatProfit(trade.profit)}`
        : '';
    const exitText = [exitType || '', profitText, exitTag]
      .filter(Boolean)
      .join(' ');

    const entryMarker = {
      time: trade.openTime,
      position: 'belowBar',
      color: '#38bdf8',
      shape: 'arrowUp',
      text: `${orderTag} Buy ${formatPrice(trade.openPrice)}`,
      id: `entry-${trade.id ?? index}`,
    };

    const exitMarker = {
      time: trade.closeTime,
      position: 'aboveBar',
      color: exitMeta.color,
      shape: exitMeta.shape,
      text: exitText || 'Exit',
      id: `exit-${trade.id ?? index}`,
    };

    return [entryMarker, exitMarker];
  });

  candleSeries.setMarkers(markers);
}

function applySettings() {
  const period = sanitizePeriod(Number(smaInput.value));
  if (!period) {
    setStatus('Enter SMA period (> 0).', true);
    return;
  }

  const hvPeriod = sanitizePeriod(Number(hvInput.value));
  if (!hvPeriod || hvPeriod < 2) {
    setStatus('Enter HV period (>= 2).', true);
    return;
  }

  const windowSize = sanitizeWindow(Number(windowInput.value));
  if (!windowSize) {
    setStatus('Enter Z-score window (min 10).', true);
    return;
  }

  if (!allCandles.length) {
    setStatus('No candles loaded.', true);
    return;
  }

  if (period > allCandles.length) {
    setStatus('Not enough candles for that SMA period.', true);
    return;
  }

  if (hvPeriod > allCandles.length) {
    setStatus('Not enough candles for that HV period.', true);
    return;
  }

  const { sma, zScore, hvZ } = calculateIndicators(
    allCandles,
    period,
    windowSize,
    hvPeriod,
  );

  currentSmaPeriod = period;
  currentHvPeriod = hvPeriod;
  currentWindowSize = windowSize;
  smaInput.value = period;
  hvInput.value = hvPeriod;
  windowInput.value = windowSize;

  smaSeries.setData(sma);
  indicatorSeries.setData(zScore);
  hvSeries.setData(hvZ);
  setStatus('');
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
  hvInput.disabled = disabled;
  windowInput.disabled = disabled;
  measureToggleBtn.disabled = disabled;
  prevTradeBtn.disabled = disabled;
  nextTradeBtn.disabled = disabled;
  gotoDateBtn.disabled = disabled;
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

  hvChart.applyOptions({
    width: hvChartEl.clientWidth,
    height: hvChartEl.clientHeight,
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

function createMeasureOverlay() {
  const container = document.createElement('div');
  container.className = 'measure-overlay';
  container.style.display = 'none';

  const rect = document.createElement('div');
  rect.className = 'measure-rect';

  const lineX = document.createElement('div');
  lineX.className = 'measure-line-x';

  const lineY = document.createElement('div');
  lineY.className = 'measure-line-y';

  const label = document.createElement('div');
  label.className = 'measure-label';

  container.append(rect, lineX, lineY, label);
  return { container, rect, lineX, lineY, label };
}

function toggleMeasure() {
  measureEnabled = !measureEnabled;
  measureToggleBtn.setAttribute('aria-pressed', String(measureEnabled));
  measureToggleBtn.textContent = measureEnabled ? 'Линейка (вкл)' : 'Линейка';

  priceChart.applyOptions({
    handleScroll: {
      mouseWheel: !measureEnabled,
      pressedMouseMove: !measureEnabled,
    },
    handleScale: {
      axisPressedMouseMove: !measureEnabled,
      pinch: !measureEnabled,
      mouseWheel: !measureEnabled,
    },
  });

  if (!measureEnabled) {
    clearMeasurement();
  }
}

function clearMeasurement() {
  measureState = null;
  measurementOverlay.container.style.display = 'none';
}

function onPointerDown(event) {
  if (!measureEnabled || event.button !== 0) {
    return;
  }
  event.preventDefault();
  const point = eventToPoint(event);
  measureState = { start: point, end: point };
  isDrawing = true;
  renderMeasurement();
}

function onPointerMove(event) {
  if (!measureEnabled || !measureState || !isDrawing) {
    return;
  }
  const point = eventToPoint(event);
  measureState.end = point;
  renderMeasurement();
}

function onPointerUp(event) {
  if (!measureEnabled || event.button !== 0 || !measureState || !isDrawing) {
    return;
  }
  const point = eventToPoint(event);
  measureState.end = point;
  isDrawing = false;
  renderMeasurement();
}

function renderMeasurement() {
  if (!measureState) {
    clearMeasurement();
    return;
  }

  const { start, end } = measureState;
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);

  measurementOverlay.container.style.display = 'block';
  measurementOverlay.rect.style.left = `${left}px`;
  measurementOverlay.rect.style.top = `${top}px`;
  measurementOverlay.rect.style.width = `${width}px`;
  measurementOverlay.rect.style.height = `${height}px`;

  measurementOverlay.lineX.style.left = `${left}px`;
  measurementOverlay.lineX.style.width = `${width}px`;
  measurementOverlay.lineX.style.top = `${end.y}px`;

  measurementOverlay.lineY.style.top = `${top}px`;
  measurementOverlay.lineY.style.height = `${height}px`;
  measurementOverlay.lineY.style.left = `${end.x}px`;

  const startPrice = candleSeries.coordinateToPrice(start.y);
  const endPrice = candleSeries.coordinateToPrice(end.y);
  const startTime = priceChart.timeScale().coordinateToTime(start.x);
  const endTime = priceChart.timeScale().coordinateToTime(end.x);
  const startLogical = priceChart.timeScale().coordinateToLogical(start.x);
  const endLogical = priceChart.timeScale().coordinateToLogical(end.x);
  const bars =
    Number.isFinite(startLogical) && Number.isFinite(endLogical)
      ? Math.abs(Math.round(endLogical - startLogical))
      : null;

  let deltaPrice = 0;
  let deltaPct = 0;
  if (Number.isFinite(startPrice) && Number.isFinite(endPrice)) {
    deltaPrice = endPrice - startPrice;
    deltaPct = startPrice !== 0 ? (deltaPrice / startPrice) * 100 : 0;
  }

  const deltaTime = formatDeltaTime(startTime, endTime);
  const labelLines = [
    `dP: ${deltaPrice.toFixed(3)} (${deltaPct.toFixed(2)}%)`,
    `Bars: ${bars ?? '-'}`,
    `Time: ${deltaTime}`,
  ];

  measurementOverlay.label.textContent = labelLines.join('\n');
  measurementOverlay.label.style.left = `${end.x}px`;
  measurementOverlay.label.style.top = `${end.y - 8}px`;
}

function eventToPoint(event) {
  const rect = priceChartEl.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function formatDeltaTime(startTime, endTime) {
  if (!startTime || !endTime) {
    return '—';
  }
  const startMs =
    typeof startTime === 'number' ? startTime * 1000 : startTime.getTime();
  const endMs = typeof endTime === 'number' ? endTime * 1000 : endTime.getTime();
  const diffMs = Math.abs(endMs - startMs);

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);

  return parts.join(' ');
}

function formatOrderTag(id) {
  if (!id || typeof id !== 'string') return '';
  return id.slice(0, 2).toUpperCase();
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

measureToggleBtn.addEventListener('click', () => toggleMeasure());

['change', 'blur'].forEach((evt) => {
  smaInput.addEventListener(evt, () => applySettings());
  hvInput.addEventListener(evt, () => applySettings());
  windowInput.addEventListener(evt, () => applySettings());
});

window.addEventListener('resize', resizeCharts);
resizeCharts();
priceChartEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);

prevTradeBtn.addEventListener('click', () => focusTrade(-1));
nextTradeBtn.addEventListener('click', () => focusTrade(1));
gotoDateBtn.addEventListener('click', () => jumpToDate(gotoDateInput.value));

bootstrap();

function focusTrade(direction) {
  if (!allTrades.length) return;
  if (currentTradeIndex === -1) {
    currentTradeIndex = 0;
  } else {
    currentTradeIndex =
      (currentTradeIndex + direction + allTrades.length) % allTrades.length;
  }
  const trade = allTrades[currentTradeIndex];
  if (trade) {
    scrollToTime(trade.openTime);
  }
}

function jumpToDate(input) {
  if (!input || !allCandles.length) return;
  const parsed = Date.parse(input.replace(' ', 'T'));
  if (!Number.isFinite(parsed)) {
    setStatus('Не получилось разобрать дату.', true);
    return;
  }
  const target = Math.floor(parsed / 1000);
  scrollToTime(target);
  setStatus('');
}

function scrollToTime(targetTime) {
  if (!Number.isFinite(targetTime) || !allCandles.length) return;
  const nearest = findNearestCandleTime(targetTime);
  if (!nearest) return;
  const look = 60 * 60 * 2; // две минуты по шкале секунд? actually 2h
  const from = nearest - look;
  const to = nearest + look;
  priceChart.timeScale().setVisibleRange({ from, to });
}

function findNearestCandleTime(targetTime) {
  let nearest = null;
  let bestDiff = Infinity;
  for (const candle of allCandles) {
    const diff = Math.abs(candle.time - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      nearest = candle.time;
    }
  }
  return nearest;
}
