const smaInput = document.getElementById('sma-input');
const windowInput = document.getElementById('window-input');
const measureToggleBtn = document.getElementById('measure-toggle');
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

const measurementOverlay = createMeasureOverlay();
priceChartEl.appendChild(measurementOverlay.container);
let measureEnabled = false;
let measureState = null;
let isDrawing = false;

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
    setStatus('Введите период SMA (> 0).', true);
    return;
  }

  const windowSize = sanitizeWindow(Number(windowInput.value));
  if (!windowSize) {
    setStatus('Введите окно Z-score (не менее 10).', true);
    return;
  }

  if (!allCandles.length) {
    setStatus('Сначала загрузите свечи.', true);
    return;
  }

  if (period > allCandles.length) {
    setStatus('Недостаточно свечей для такого периода.', true);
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
    const price = candles[i].low; // отклонения считаем от low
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
    `ΔP: ${deltaPrice.toFixed(3)} (${deltaPct.toFixed(2)}%)`,
    `Свечи: ${bars ?? '—'}`,
    `Δt: ${deltaTime}`,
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
  if (days) parts.push(`${days}д`);
  if (hours) parts.push(`${hours}ч`);
  parts.push(`${minutes}м`);

  return parts.join(' ');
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
  measureToggleBtn.disabled = disabled;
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

priceChartEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);

measureToggleBtn.addEventListener('click', () => toggleMeasure());

['change', 'blur'].forEach((evt) => {
  smaInput.addEventListener(evt, () => applySettings());
  windowInput.addEventListener(evt, () => applySettings());
});

window.addEventListener('resize', resizeCharts);
resizeCharts();

bootstrap();
