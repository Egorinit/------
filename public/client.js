import { fetchCandles, fetchTrades, fetchIndicators } from './lib/api.js';

const measureToggleBtn = document.getElementById('measure-toggle');
const prevTradeBtn = document.getElementById('prev-trade');
const nextTradeBtn = document.getElementById('next-trade');
const gotoDateInput = document.getElementById('goto-date');
const gotoDateBtn = document.getElementById('goto-date-btn');
const statusEl = document.getElementById('status');
const priceChartEl = document.getElementById('price-chart');
const oscContainerEl = document.getElementById('oscillator-charts');
const chartPanelEl = document.getElementById('chart-panel');
const chartWrapperEl = document.getElementById('chart-wrapper');
const dragHandleEl = document.getElementById('chart-drag-handle');
const oscResizerEl = document.getElementById('osc-resizer');
const indicatorToggleBtn = document.getElementById('indicator-toggle');
const indicatorListEl = document.getElementById('indicator-list');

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

const candleSeries = priceChart.addCandlestickSeries({
  upColor: '#22d3ee',
  downColor: '#ef4444',
  wickUpColor: '#22d3ee',
  wickDownColor: '#ef4444',
  borderVisible: false,
});

const measurementOverlay = createMeasureOverlay();
priceChartEl.appendChild(measurementOverlay.container);
let measureEnabled = false;
let measureState = null;
let isDrawing = false;

let allCandles = [];
let allTrades = [];
let currentTradeIndex = -1;
let currentIndicators = [];
let dragState = null;
let oscResizeState = null;
let priceOscRatio = 0.7; // доля высоты цены относительно суммы (без разделителя)

// динамические коллекции серий
const overlaySeries = new Map(); // key: indicatorId:seriesId -> series
const oscillatorCharts = new Map(); // key: indicatorId -> {chart, series: Map}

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
  syncAllOscillatorsRange();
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
    const exitText = [exitType || '', profitText, orderTag]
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

function renderIndicatorPayload(indicators) {
  if (!Array.isArray(indicators) || !indicators.length) {
    clearOverlays();
    clearOscillators();
    currentIndicators = [];
    renderIndicatorList();
    return false;
  }

  currentIndicators = indicators;
  const overlays = indicators.filter((item) => item.type === 'overlay');
  const oscillators = indicators.filter((item) => item.type === 'oscillator');

  renderOverlays(overlays);
  renderOscillators(oscillators);
  renderIndicatorList();

  return true;
}

function renderOverlays(overlays) {
  // удалить старые серии
  overlaySeries.forEach((series) => {
    priceChart.removeSeries(series);
  });
  overlaySeries.clear();

  overlays.forEach((indicator, idx) => {
    if (!Array.isArray(indicator.series)) return;
    indicator.series.forEach((serie, serieIdx) => {
      if (!Array.isArray(serie.data)) return;
      const key = `${indicator.id}:${serie.id ?? serieIdx}`;
      const series = createSeries(priceChart, serie.kind || 'line', {
        color: serie.color || defaultOverlayColor(idx, serieIdx),
        lineWidth: 2,
      });
      series.setData(serie.data);
      overlaySeries.set(key, series);
    });
  });
}

function renderOscillators(oscillators) {
  // очистка контейнера
  clearOscillators();

  oscillators.forEach((indicator, idx) => {
    if (!Array.isArray(indicator.series)) return;

    const wrap = document.createElement('div');
    wrap.className = 'oscillator-chart';
    oscContainerEl.appendChild(wrap);

    const chart = LightweightCharts.createChart(wrap, {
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

    linkTimeScales(priceChart, chart);
    oscillatorCharts.forEach((existing) => linkTimeScales(existing.chart, chart));

    const seriesMap = new Map();
    indicator.series.forEach((serie, serieIdx) => {
      if (!Array.isArray(serie.data)) return;
      const key = `${indicator.id}:${serie.id ?? serieIdx}`;
      const series = createSeries(chart, serie.kind || 'line', {
        color: serie.color || defaultOscColor(idx, serieIdx),
        lineWidth: 2,
      });
      series.setData(serie.data);
      seriesMap.set(key, series);
    });

    if (Array.isArray(indicator.levels)) {
      indicator.levels.forEach((level) => {
        if (typeof level?.value !== 'number') return;
        chart.addLineSeries({
          color: 'transparent',
          priceLineVisible: false,
          lastValueVisible: false,
        }).createPriceLine({
          price: level.value,
          color: level.color || '#94a3b8',
          lineWidth: 1,
          lineStyle: LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: level.title || '',
        });
      });
    }

    oscillatorCharts.set(indicator.id, { chart, series: seriesMap, container: wrap });
    resizeChart(chart, wrap);
  });
}

function clearOverlays() {
  overlaySeries.forEach((series) => priceChart.removeSeries(series));
  overlaySeries.clear();
}

function clearOscillators() {
  oscillatorCharts.forEach(({ chart, container }) => {
    chart.remove();
    container.remove();
  });
  oscillatorCharts.clear();
}

function createSeries(chart, kind, options = {}) {
  const normalized = kind.toLowerCase();
  if (normalized === 'histogram') {
    return chart.addHistogramSeries(options);
  }
  if (normalized === 'area') {
    return chart.addAreaSeries(options);
  }
  return chart.addLineSeries(options);
}

function defaultOverlayColor(i, j) {
  const palette = ['#facc15', '#34d399', '#38bdf8', '#a855f7', '#fb7185'];
  return palette[(i + j) % palette.length];
}

function defaultOscColor(i, j) {
  const palette = ['#60a5fa', '#f43f5e', '#22c55e', '#c084fc', '#fb923c'];
  return palette[(i + j) % palette.length];
}

function renderIndicatorList() {
  if (!indicatorListEl) return;
  indicatorListEl.innerHTML = '';

  if (!currentIndicators.length) {
    const empty = document.createElement('div');
    empty.className = 'indicator-item';
    empty.textContent = 'Индикаторы не загружены.';
    indicatorListEl.appendChild(empty);
    return;
  }

  currentIndicators.forEach((ind) => {
    const item = document.createElement('div');
    item.className = 'indicator-item';

    const title = document.createElement('div');
    title.className = 'indicator-title';
    title.textContent = ind.name || ind.id;

    const meta = document.createElement('div');
    meta.className = 'indicator-meta';
    const seriesCount = Array.isArray(ind.series) ? ind.series.length : 0;
    meta.textContent = `${ind.type || 'overlay'} · серий: ${seriesCount}`;

    item.appendChild(title);
    item.appendChild(meta);

    if (ind.description) {
      const desc = document.createElement('div');
      desc.className = 'indicator-desc';
      desc.textContent = ind.description;
      item.appendChild(desc);
    }

    indicatorListEl.appendChild(item);
  });
}

function toggleIndicatorList() {
  if (!indicatorListEl) return;
  if (indicatorListEl.hidden) {
    renderIndicatorList();
    indicatorListEl.hidden = false;
  } else {
    indicatorListEl.hidden = true;
  }
}

function toggleControls(disabled) {
  measureToggleBtn.disabled = disabled;
  prevTradeBtn.disabled = disabled;
  nextTradeBtn.disabled = disabled;
  gotoDateBtn.disabled = disabled;
  indicatorToggleBtn.disabled = disabled;
  if (dragHandleEl) {
    dragHandleEl.style.pointerEvents = disabled ? 'none' : 'auto';
  }
  if (oscResizerEl) {
    oscResizerEl.style.pointerEvents = disabled ? 'none' : 'auto';
  }
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', Boolean(isError));
}

function resizeCharts() {
  applyRatioHeights();
  layoutOscillatorHeights();
  resizeChart(priceChart, priceChartEl);
  oscillatorCharts.forEach(({ chart, container }) => resizeChart(chart, container));
}

function resizeChart(chart, element) {
  chart.applyOptions({
    width: element.clientWidth,
    height: element.clientHeight || 180,
  });
}

function syncAllOscillatorsRange() {
  const priceRange = priceChart.timeScale().getVisibleLogicalRange();
  if (!priceRange) return;
  oscillatorCharts.forEach(({ chart }) => {
    chart.timeScale().setVisibleLogicalRange(priceRange);
  });
}

function linkTimeScales(chartA, chartB) {
  let updatingFromA = false;
  let updatingFromB = false;

  chartA.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (!range || updatingFromB) return;
    updatingFromA = true;
    chartB.timeScale().setVisibleLogicalRange(range);
    updatingFromA = false;
  });

  chartB.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (!range || updatingFromA) return;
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
  if (!measureEnabled || event.button !== 0) return;
  event.preventDefault();
  const point = eventToPoint(event);
  measureState = { start: point, end: point };
  isDrawing = true;
  renderMeasurement();
}

function onPointerMove(event) {
  if (!measureEnabled || !measureState || !isDrawing) return;
  const point = eventToPoint(event);
  measureState.end = point;
  renderMeasurement();
}

function onPointerUp(event) {
  if (!measureEnabled || event.button !== 0 || !measureState || !isDrawing) return;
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
  if (!startTime || !endTime) return '-';
  const startMs = typeof startTime === 'number' ? startTime * 1000 : startTime.getTime();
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

function formatPrice(value) {
  return Number(value).toFixed(2);
}

function formatProfit(value) {
  if (!Number.isFinite(value)) return '0.00';
  return value.toFixed(2);
}

async function bootstrap() {
  setStatus('Загрузка данных...');
  toggleControls(true);

  try {
    const [candles, trades, indicators] = await Promise.all([
      fetchCandles(),
      fetchTrades(),
      fetchIndicators(),
    ]);
    allCandles = candles;
    allTrades = trades;
    renderCandles(allCandles);
    renderTrades(allTrades);
    const applied = renderIndicatorPayload(indicators);
    setStatus(applied ? 'Индикаторы из JSON загружены.' : 'Индикаторы не найдены.');
  } catch (error) {
    console.error(error);
    setStatus('Ошибка загрузки данных.', true);
  } finally {
    toggleControls(false);
  }
}

measureToggleBtn.addEventListener('click', () => toggleMeasure());
indicatorToggleBtn.addEventListener('click', () => toggleIndicatorList());

window.addEventListener('click', (event) => {
  if (
    indicatorListEl.hidden ||
    indicatorListEl.contains(event.target) ||
    indicatorToggleBtn.contains(event.target)
  ) {
    return;
  }
  indicatorListEl.hidden = true;
});

window.addEventListener('resize', resizeCharts);
if (chartWrapperEl && typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(() => resizeCharts());
  observer.observe(chartWrapperEl);
}
resizeCharts();
priceChartEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);

prevTradeBtn.addEventListener('click', () => focusTrade(-1));
nextTradeBtn.addEventListener('click', () => focusTrade(1));
gotoDateBtn.addEventListener('click', () => jumpToDate(gotoDateInput.value));

if (dragHandleEl && chartPanelEl) {
  dragHandleEl.addEventListener('pointerdown', onDragStart);
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
}

if (oscResizerEl && chartWrapperEl) {
  oscResizerEl.addEventListener('pointerdown', onOscResizeStart);
  window.addEventListener('pointermove', onOscResizeMove);
  window.addEventListener('pointerup', onOscResizeEnd);
}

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
    setStatus('Введите дату в формате YYYY-MM-DD HH:MM.', true);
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
  const look = 60 * 60 * 2; // 2 часа окна вокруг точки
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

function onDragStart(event) {
  if (!chartPanelEl) return;
  event.preventDefault();
  const rect = chartPanelEl.getBoundingClientRect();
  const currentX = Number(chartPanelEl.dataset.dx || 0);
  const currentY = Number(chartPanelEl.dataset.dy || 0);
  dragState = {
    startX: event.clientX,
    startY: event.clientY,
    baseX: currentX,
    baseY: currentY,
  };
  dragHandleEl?.setPointerCapture(event.pointerId);
}

function onDragMove(event) {
  if (!dragState || !chartPanelEl) return;
  const dx = event.clientX - dragState.startX;
  const dy = event.clientY - dragState.startY;
  const nextX = dragState.baseX + dx;
  const nextY = dragState.baseY + dy;
  chartPanelEl.dataset.dx = String(nextX);
  chartPanelEl.dataset.dy = String(nextY);
  chartPanelEl.style.transform = `translate(${nextX}px, ${nextY}px)`;
}

function onDragEnd(event) {
  if (dragState && dragHandleEl) {
    try {
      dragHandleEl.releasePointerCapture(event.pointerId);
    } catch (_) {
      // ignore
    }
  }
  dragState = null;
}

function onOscResizeStart(event) {
  if (!chartWrapperEl || !oscContainerEl || !priceChartEl) return;
  event.preventDefault();
  const resizerH = oscResizerEl?.offsetHeight || 0;
  const padding = getWrapperPadding();
  const available = chartWrapperEl.clientHeight - resizerH - padding;
  const priceHeight = priceChartEl.clientHeight;
  const oscHeight = oscContainerEl.clientHeight;
  oscResizeState = {
    startY: event.clientY,
    available,
    priceHeight,
    oscHeight,
  };
  oscResizerEl?.setPointerCapture(event.pointerId);
}

function onOscResizeMove(event) {
  if (!oscResizeState || !chartWrapperEl || !oscContainerEl || !priceChartEl) return;
  const dy = event.clientY - oscResizeState.startY;
  const minPrice = 200;
  const minOsc = 120;
  const total = Math.max(minPrice + minOsc, oscResizeState.available);
  let newPrice = oscResizeState.priceHeight + dy;
  newPrice = Math.max(minPrice, Math.min(newPrice, total - minOsc));
  priceOscRatio = Math.min(0.9, Math.max(0.1, newPrice / total));
  applyRatioHeights();
  resizeCharts();
}

function onOscResizeEnd(event) {
  if (oscResizeState && oscResizerEl) {
    try {
      oscResizerEl.releasePointerCapture(event.pointerId);
    } catch (_) {
      // ignore
    }
  }
  oscResizeState = null;
}

function getWrapperPadding() {
  if (!chartWrapperEl) return 0;
  const styles = getComputedStyle(chartWrapperEl);
  const top = parseFloat(styles.paddingTop || '0');
  const bottom = parseFloat(styles.paddingBottom || '0');
  return top + bottom;
}

function getWrapperGap() {
  if (!chartWrapperEl) return 0;
  const styles = getComputedStyle(chartWrapperEl);
  const rowGap = parseFloat(styles.rowGap || styles.gap || '0');
  return Number.isFinite(rowGap) ? rowGap : 0;
}

function applyRatioHeights() {
  if (!chartWrapperEl || !priceChartEl || !oscContainerEl) return;
  const resizerH = oscResizerEl?.offsetHeight || 0;
  const padding = getWrapperPadding();
  const gap = getWrapperGap();
  const itemCount = chartWrapperEl.children ? chartWrapperEl.children.length : 3;
  const totalGap = gap * Math.max(0, itemCount - 1);
  let available = chartWrapperEl.clientHeight - resizerH - padding - totalGap;
  if (!Number.isFinite(available) || available <= 0) {
    available = Math.max(320, (window.innerHeight || 800) * 0.6);
  }
  const minPrice = 200;
  const minOsc = 120;

  let price = available * priceOscRatio;
  let osc = available - price;

  if (price < minPrice) {
    price = minPrice;
    osc = available - price;
  }
  if (osc < minOsc) {
    osc = minOsc;
    price = available - osc;
  }

  // если после ограничений сумма больше доступной, пропорционально ужимаем
  const sum = price + osc;
  if (sum > available && sum > 0) {
    const scale = available / sum;
    price *= scale;
    osc *= scale;
  }

  priceOscRatio = price / (price + osc || 1);
  priceChartEl.style.height = `${price}px`;
  oscContainerEl.style.height = `${osc}px`;
}

function layoutOscillatorHeights() {
  if (!oscContainerEl) return;
  const oscCharts = Array.from(
    oscContainerEl.querySelectorAll('.oscillator-chart'),
  );
  if (!oscCharts.length) return;
  const gap = 10;
  const totalHeight = oscContainerEl.clientHeight;
  const available = totalHeight - gap * (oscCharts.length - 1);
  const perHeight = Math.max(100, available / oscCharts.length);
  oscCharts.forEach((el) => {
    el.style.height = `${perHeight}px`;
    el.style.minHeight = `${perHeight}px`;
  });
}
