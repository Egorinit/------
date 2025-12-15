import {
  fetchCandles,
  fetchTrades,
  fetchIndicators,
  fetchPnl,
  fetchParams,
} from './lib/api.js';

const measureToggleBtn = document.getElementById('measure-toggle');
const prevTradeBtn = document.getElementById('prev-trade');
const nextTradeBtn = document.getElementById('next-trade');
const gotoDateInput = document.getElementById('goto-date');
const gotoDateBtn = document.getElementById('goto-date-btn');
const statusEl = document.getElementById('status');
const priceChartEl = document.getElementById('price-chart');
const chartPanelEl = document.getElementById('chart-panel');
const chartWrapperEl = document.getElementById('chart-wrapper');
const dragHandleEl = null; // РѕС‚РґРµР»СЊРЅС‹Р№ drag РЅРµ РёСЃРїРѕР»СЊР·СѓРµРј
const chartToggleBtn = document.getElementById('chart-toggle');
const chartCloseBtn = document.getElementById('chart-close');
const oscContainerEl = document.getElementById('oscillator-charts');
const oscPanelEl = document.getElementById('osc-panel');
const indicatorToggleBtn = document.getElementById('indicator-toggle');
const indicatorListEl = document.getElementById('indicator-list');
const pnlToggleBtn = document.getElementById('pnl-toggle');
const pnlPanelEl = document.getElementById('pnl-panel');
const pnlChartEl = document.getElementById('pnl-chart');
const pnlMetricsEl = document.getElementById('pnl-metrics');
const pnlDragHandle = document.getElementById('pnl-drag-handle');
const pnlCloseBtn = document.getElementById('pnl-close');
const paramsToggleBtn = document.getElementById('params-toggle');
const paramsPanelEl = document.getElementById('params-panel');
const paramsCloseBtn = document.getElementById('params-close');
const paramsDragHandle = document.getElementById('params-drag-handle');
const paramsTableLeft = document.getElementById('params-table-left');
const paramsTableRight = document.getElementById('params-table-right');

class PanelController {
  constructor({ panelEl, dragHandle, toggleBtn, closeBtn, onShow, onHide }) {
    this.panelEl = panelEl;
    this.dragHandle = dragHandle;
    this.toggleBtn = toggleBtn;
    this.closeBtn = closeBtn;
    this.onShow = onShow;
    this.onHide = onHide;
    if (!panelEl) return;
    this.init();
  }

  init() {
    this.bindDrag();
    this.bindToggles();
  }

  bindDrag() {
    if (!this.panelEl || !this.dragHandle) return;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    this.dragHandle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.no-drag')) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.panelEl.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;
      this.panelEl.style.position = 'absolute';
      this.panelEl.style.margin = '0';
      this.panelEl.style.right = 'auto';
      this.panelEl.style.bottom = 'auto';
      e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      this.panelEl.style.left = `${startLeft + dx}px`;
      this.panelEl.style.top = `${startTop + dy}px`;
    });

    window.addEventListener('pointerup', () => {
      dragging = false;
    });
  }

  bindToggles() {
    if (this.toggleBtn) {
      this.toggleBtn.addEventListener('click', () => this.toggle());
    }
    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hide();
      });
    }
  }

  show() {
    this.setVisible(true);
  }

  hide() {
    this.setVisible(false);
  }

  toggle() {
    const hidden =
      this.panelEl.classList.contains('is-hidden') ||
      this.panelEl.hasAttribute('hidden');
    this.setVisible(hidden);
  }

  setVisible(show) {
    if (!this.panelEl) return;
    if (show) {
      this.panelEl.classList.remove('is-hidden');
      this.panelEl.removeAttribute('hidden');
      if (typeof this.onShow === 'function') this.onShow();
    } else {
      this.panelEl.classList.add('is-hidden');
      this.panelEl.setAttribute('hidden', 'hidden');
      if (typeof this.onHide === 'function') this.onHide();
    }
  }
}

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

let pnlChart = null;
let pnlSeries = null;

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
let syncingWidth = false;
let pnlData = []; // РёСЃС…РѕРґРЅС‹Рµ С‚РѕС‡РєРё PNL
let pnlDisplayData = []; // РѕС‚РѕР±СЂР°Р¶Р°РµРјС‹Рµ (СЃСЌРјРїР»РёСЂРѕРІР°РЅРЅС‹Рµ) С‚РѕС‡РєРё
let pnlMetrics = {};
let paramsData = [];
let pnlPanelController = null;
let paramsPanelController = null;
let chartPanelController = null;
let chartDataLoaded = false;
let chartDataLoading = false;
let chartInitiallyHidden = false;

// РґРёРЅР°РјРёС‡РµСЃРєРёРµ РєРѕР»Р»РµРєС†РёРё СЃРµСЂРёР№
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

  // если в одну секунду много маркеров, слегка сдвинем их по времени,
  // чтобы движок не схлопывал дубликаты
  const timeUsage = new Map();
  const uniqueTime = (t, pos, color, shape) => {
    const key = `${t}-${pos}-${color}-${shape}`;
    const count = timeUsage.get(key) ?? 0;
    timeUsage.set(key, count + 1);
    return t + count; // сдвиг на целые секунды, чтобы точно не схлопывались
  };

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
      time: uniqueTime(trade.openTime, 'belowBar', '#22c55e', 'arrowUp'),
      position: 'belowBar',
      color: '#22c55e',
      shape: 'arrowUp',
      text: '',
      size: 1.6,
      id: `entry-${trade.id ?? index}`,
    };

    const exitMarker = {
      time: uniqueTime(trade.closeTime, 'aboveBar', '#ef4444', 'arrowDown'),
      position: 'aboveBar',
      color: '#ef4444',
      shape: 'arrowDown',
      text: '',
      size: 1.6,
      id: `exit-${trade.id ?? index}`,
    };

    return [entryMarker, exitMarker];
  });

  // группируем маркеры с одинаковыми временем/позицией/цветом,
  // чтобы не терять метки при зуме, но сохранять разные стороны
  const grouped = new Map();
  for (const marker of markers) {
    const key = `${marker.time}-${marker.position}-${marker.color}-${marker.shape}`;
    const existing = grouped.get(key);
    if (existing) {
      const combined = [existing.text, marker.text].filter(Boolean).join('\n');
      existing.text = combined;
    } else {
      grouped.set(key, { ...marker });
    }
  }

  candleSeries.setMarkers([...grouped.values()]);
}

function ensurePnlChart() {
  if (pnlChart || !pnlChartEl) return;
  pnlChart = LightweightCharts.createChart(pnlChartEl, {
    ...baseChartOptions,
    timeScale: {
      ...baseTimeScale,
      visible: true,
      tickMarkFormatter: formatTimeLabel,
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
  pnlSeries = pnlChart.addAreaSeries({
    topColor: 'rgba(56, 189, 248, 0.3)',
    bottomColor: 'rgba(56, 189, 248, 0.05)',
    lineColor: '#38bdf8',
    lineWidth: 2,
  });
}

function renderPnl(series) {
  ensurePnlChart();
  pnlData = Array.isArray(series) ? series : [];
  updatePnlSeriesForSize();
}

function renderPnlMetrics(metrics) {
  pnlMetrics = metrics || {};
  if (!pnlMetricsEl) return;
  pnlMetricsEl.innerHTML = '';
  const entries = [
    { label: 'Start', value: pnlMetrics.start },
    { label: 'End', value: pnlMetrics.end },
    { label: 'Total %', value: pnlMetrics.totalReturn },
    { label: 'Max DD %', value: pnlMetrics.maxDrawdown },
    { label: 'Sharpe', value: pnlMetrics.sharpe },
  ];
  entries.forEach((item) => {
    const el = document.createElement('div');
    el.className = 'metric';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = item.label;
    const val = document.createElement('span');
    val.className = 'value';
    val.textContent =
      item.value === undefined || item.value === null
        ? '-'
        : typeof item.value === 'number'
          ? item.value.toFixed(2)
          : String(item.value);
    el.append(label, val);
    pnlMetricsEl.appendChild(el);
  });
}

function renderParams(params) {
  paramsData = Array.isArray(params) ? params : [];
  if (!paramsTableLeft || !paramsTableRight) return;
  paramsTableLeft.innerHTML = '';
  paramsTableRight.innerHTML = '';
  const mid = Math.ceil(paramsData.length / 2);
  const left = paramsData.slice(0, mid);
  const right = paramsData.slice(mid);
  const renderInto = (target, rows) => {
    rows.forEach((row) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      const valueTd = document.createElement('td');
      const typeTd = document.createElement('td');
      const descTd = document.createElement('td');
      nameTd.textContent = row.name ?? '';
      valueTd.textContent = row.value ?? '';
      typeTd.textContent = row.type ?? '';
      descTd.textContent = row.description ?? '';
      tr.append(nameTd, valueTd, typeTd, descTd);
      target.appendChild(tr);
    });
  };
  renderInto(paramsTableLeft, left);
  renderInto(paramsTableRight, right);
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

  renderOverlays(overlays, allCandles.length);
  renderOscillators(oscillators, allCandles.length);
  renderIndicatorList();

  return true;
}

function renderOverlays(overlays, candleCount) {
  // СѓРґР°Р»РёС‚СЊ СЃС‚Р°СЂС‹Рµ СЃРµСЂРёРё
  overlaySeries.forEach((series) => {
    priceChart.removeSeries(series);
  });
  overlaySeries.clear();

  overlays.forEach((indicator, idx) => {
    if (!Array.isArray(indicator.series)) return;
    indicator.series.forEach((serie, serieIdx) => {
      if (!Array.isArray(serie.data)) return;
      const sliced =
        allCandles.length && serie.data.length > allCandles.length
          ? serie.data.slice(serie.data.length - allCandles.length)
          : serie.data;
      const key = `${indicator.id}:${serie.id ?? serieIdx}`;
      const series = createSeries(priceChart, serie.kind || 'line', {
        color: serie.color || defaultOverlayColor(idx, serieIdx),
        lineWidth: 2,
      });
      series.setData(sliced);
      overlaySeries.set(key, series);
    });
  });
}

function renderOscillators(oscillators, candleCount) {
  // РѕС‡РёСЃС‚РєР° РєРѕРЅС‚РµР№РЅРµСЂР°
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
    const priceRange = priceChart.timeScale().getVisibleLogicalRange();
    if (priceRange) {
      chart.timeScale().setVisibleLogicalRange(priceRange);
    }

    const seriesMap = new Map();
    indicator.series.forEach((serie, serieIdx) => {
      if (!Array.isArray(serie.data)) return;
      const sliced =
        allCandles.length && serie.data.length > allCandles.length
          ? serie.data.slice(serie.data.length - allCandles.length)
          : serie.data;
      const key = `${indicator.id}:${serie.id ?? serieIdx}`;
      const series = createSeries(chart, serie.kind || 'line', {
        color: serie.color || defaultOscColor(idx, serieIdx),
        lineWidth: 2,
      });
      series.setData(sliced);
      seriesMap.set(key, series);
    });
    chart.timeScale().fitContent();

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

  syncAllOscillatorsRange();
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
    empty.textContent = 'РРЅРґРёРєР°С‚РѕСЂС‹ РЅРµ Р·Р°РіСЂСѓР¶РµРЅС‹.';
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
    meta.textContent = `${ind.type || 'overlay'} В· СЃРµСЂРёР№: ${seriesCount}`;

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
  if (chartToggleBtn) chartToggleBtn.disabled = disabled;
  if (paramsToggleBtn) paramsToggleBtn.disabled = disabled;
  if (pnlToggleBtn) pnlToggleBtn.disabled = disabled;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', Boolean(isError));
}

function resizeCharts() {
  layoutOscillatorHeights();
  if (chartPanelEl && oscPanelEl) {
    const w = chartPanelEl.clientWidth;
    oscPanelEl.style.width = `${w}px`;
  }
  resizeChart(priceChart, priceChartEl);
  oscillatorCharts.forEach(({ chart, container }) => resizeChart(chart, container));
  if (pnlChart && pnlChartEl) {
    resizeChart(pnlChart, pnlChartEl);
    updatePnlSeriesForSize();
  }
}

function resizeChart(chart, element) {
  chart.applyOptions({
    width: element.clientWidth,
    height: element.clientHeight || 180,
  });
}

function updatePnlSeriesForSize() {
  if (!pnlSeries || !pnlChart || !pnlChartEl) return;
  const display = getPnlDisplayData();
  pnlDisplayData = display;
  pnlSeries.setData(display);
  fitPnlFullRange();
}

function getPnlDisplayData() {
  if (!Array.isArray(pnlData) || !pnlData.length) return [];
  const maxPoints = Math.max(50, Math.floor((pnlChartEl?.clientWidth || 600) / 2));
  const total = pnlData.length;
  if (total <= maxPoints) return pnlData;

  const step = Math.ceil(total / maxPoints);
  const result = [];
  for (let i = 0; i < total; i += step) {
    // Р±РµСЂРµРј РїРѕСЃР»РµРґРЅСЋСЋ С‚РѕС‡РєСѓ РєРѕСЂР·РёРЅС‹, С‡С‚РѕР±С‹ Р»РёРЅРёСЏ С€Р»Р° РїРѕ СЂРµР°Р»СЊРЅС‹Рј closing Р·РЅР°С‡РµРЅРёСЏРј
    const bucketEnd = Math.min(total - 1, i + step - 1);
    result.push(pnlData[bucketEnd]);
  }
  // РіР°СЂР°РЅС‚РёСЂСѓРµРј РїРѕСЃР»РµРґРЅСЋСЋ С‚РѕС‡РєСѓ
  if (result[result.length - 1]?.time !== pnlData[total - 1].time) {
    result.push(pnlData[total - 1]);
  }
  return result;
}

function initPanelControllers() {
  chartPanelController = new PanelController({
    panelEl: chartPanelEl,
    dragHandle: dragHandleEl,
    toggleBtn: chartToggleBtn,
    closeBtn: chartCloseBtn,
    onShow: () => {
      chartPanelEl.style.width = '';
      chartPanelEl.style.height = '';
      if (oscPanelEl) {
        oscPanelEl.classList.remove('is-hidden');
        oscPanelEl.removeAttribute('hidden');
      }
      loadChartDataOnce();
      resizeCharts();
    },
    onHide: () => {
      if (oscPanelEl) {
        oscPanelEl.classList.add('is-hidden');
        oscPanelEl.setAttribute('hidden', 'hidden');
      }
    },
  });

  pnlPanelController = new PanelController({
    panelEl: pnlPanelEl,
    dragHandle: pnlDragHandle,
    toggleBtn: pnlToggleBtn,
    closeBtn: pnlCloseBtn,
  });

  paramsPanelController = new PanelController({
    panelEl: paramsPanelEl,
    dragHandle: paramsDragHandle,
    toggleBtn: paramsToggleBtn,
    closeBtn: paramsCloseBtn,
  });
}

function toggleParamsPanel(show) {
  if (!paramsPanelController) return;
  if (show === true) return paramsPanelController.show();
  if (show === false) return paramsPanelController.hide();
  paramsPanelController.toggle();
}

function fitPnlFullRange() {
  const data = pnlDisplayData.length ? pnlDisplayData : pnlData;
  if (!pnlChart || !data.length) return;
  const ts = pnlChart.timeScale();
  const firstTime = data[0]?.time;
  const lastTime = data[data.length - 1]?.time;
  if (!Number.isFinite(firstTime) || !Number.isFinite(lastTime)) return;
  try {
    const fromLogical = ts.timeToLogical(firstTime);
    const toLogical = ts.timeToLogical(lastTime);
    if (Number.isFinite(fromLogical) && Number.isFinite(toLogical)) {
      ts.setVisibleLogicalRange({ from: fromLogical, to: toLogical });
      return;
    }
  } catch (e) {
    // timeToLogical РјРѕР¶РµС‚ Р±С‹С‚СЊ РЅРµРґРѕСЃС‚СѓРїРµРЅ РІ РЅРµРєРѕС‚РѕСЂС‹С… РІРµСЂСЃРёСЏС…
  }
  ts.setVisibleRange({ from: firstTime, to: lastTime });
}

function togglePnlPanel(show) {
  if (!pnlPanelController) return;
  if (show === true) return pnlPanelController.show();
  if (show === false) return pnlPanelController.hide();
  pnlPanelController.toggle();
  if (!pnlPanelEl.classList.contains('is-hidden')) {
    refreshPnlLayout();
  }
}

function refreshPnlLayout() {
  if (pnlChart && pnlChartEl) {
    resizeChart(pnlChart, pnlChartEl);
    updatePnlSeriesForSize();
  }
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
  measureToggleBtn.textContent = measureEnabled ? 'Р›РёРЅРµР№РєР° (РІРєР»)' : 'Р›РёРЅРµР№РєР°';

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
  // спрячем график/осциллятор при старте, чтобы не грузить свечи сразу
  if (!chartInitiallyHidden) {
    if (chartPanelEl) {
      chartPanelEl.classList.add('is-hidden');
      chartPanelEl.setAttribute('hidden', 'hidden');
    }
    if (oscPanelEl) {
      oscPanelEl.classList.add('is-hidden');
      oscPanelEl.setAttribute('hidden', 'hidden');
    }
    chartInitiallyHidden = true;
  }

  setStatus('Загружаем PNL и параметры...');
  toggleControls(true);

  try {
    const [pnlPayload, params] = await Promise.all([fetchPnl(), fetchParams()]);
    renderPnl(pnlPayload.series);
    renderPnlMetrics(pnlPayload.metrics);
    renderParams(params);
    setStatus('Готово. График не загружен.');
  } catch (error) {
    console.error(error);
    setStatus('Ошибка загрузки PNL/параметров.', true);
  } finally {
    toggleControls(false);
  }
}

async function loadChartDataOnce() {
  if (chartDataLoaded || chartDataLoading) return;
  chartDataLoading = true;
  setStatus('Загружаем график...');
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
    setStatus(
      applied
        ? 'Индикаторы из JSON загружены.'
        : 'График загружен. Индикаторы не найдены.',
    );
    chartDataLoaded = true;
    if (chartPanelEl) {
      chartPanelEl.classList.remove('is-hidden');
      chartPanelEl.removeAttribute('hidden');
    }
    if (oscPanelEl) {
      oscPanelEl.classList.remove('is-hidden');
      oscPanelEl.removeAttribute('hidden');
    }
    resizeCharts();
  } catch (error) {
    console.error(error);
    setStatus('Ошибка загрузки графика.', true);
  } finally {
    chartDataLoading = false;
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
if (typeof ResizeObserver !== 'undefined') {
  if (chartWrapperEl) {
    const observer = new ResizeObserver(() => resizeCharts());
    observer.observe(chartWrapperEl);
  }
  if (chartPanelEl) {
    const groupObserver = new ResizeObserver(() => resizeCharts());
    groupObserver.observe(chartPanelEl);
  }

  if (oscPanelEl) {
    const oscResizeObserver = new ResizeObserver(() => resizeCharts());
    oscResizeObserver.observe(oscPanelEl);
  }

  if (pnlPanelEl) {
    const pnlResizeObserver = new ResizeObserver(() => resizeCharts());
    pnlResizeObserver.observe(pnlPanelEl);
  }

  if (pnlChartEl) {
    const pnlInnerObserver = new ResizeObserver(() => resizeCharts());
    pnlInnerObserver.observe(pnlChartEl);
  }

  if (chartPanelEl && oscPanelEl) {
    const syncObserver = new ResizeObserver((entries) => {
      if (!entries.length) return;
      const width = entries[0].contentRect.width;
      syncPanelsWidth(width);
    });
    syncObserver.observe(chartPanelEl);
  }
}
resizeCharts();
priceChartEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
initPanelControllers();

prevTradeBtn.addEventListener('click', () => focusTrade(-1));
nextTradeBtn.addEventListener('click', () => focusTrade(1));
gotoDateBtn.addEventListener('click', () => jumpToDate(gotoDateInput.value));

// drag РїР°РЅРµР»Рё РѕС‚РєР»СЋС‡РµРЅ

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
    setStatus('Р’РІРµРґРёС‚Рµ РґР°С‚Сѓ РІ С„РѕСЂРјР°С‚Рµ YYYY-MM-DD HH:MM.', true);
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
  const look = 60 * 60 * 2; // 2 С‡Р°СЃР° РѕРєРЅР° РІРѕРєСЂСѓРі С‚РѕС‡РєРё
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

// drag РїР°РЅРµР»Рё РѕС‚РєР»СЋС‡РµРЅ

function layoutOscillatorHeights() {
  if (!oscContainerEl) return;
  const oscCharts = Array.from(
    oscContainerEl.querySelectorAll('.oscillator-chart'),
  );
  if (!oscCharts.length) return;
  const paddingTop = parseFloat(
    getComputedStyle(oscContainerEl).paddingTop || '0',
  );
  const paddingBottom = parseFloat(
    getComputedStyle(oscContainerEl).paddingBottom || '0',
  );
  const gap = 10;
  const totalHeight = oscContainerEl.clientHeight;
  const available = totalHeight - paddingTop - paddingBottom;
  const contentHeight = available - gap * (oscCharts.length - 1);
  const perHeight = Math.max(120, contentHeight / oscCharts.length);
  oscCharts.forEach((el) => {
    el.style.height = `${perHeight}px`;
    el.style.minHeight = `${perHeight}px`;
  });
}

function syncPanelsWidth(width) {
  if (!chartPanelEl || !oscPanelEl) return;
  if (syncingWidth) return;
  syncingWidth = true;
  const maxWidth = Math.max(320, (document.documentElement.clientWidth || 0) - 40);
  const clamped = Math.min(Math.max(480, width), maxWidth);
  chartPanelEl.style.width = `${clamped}px`;
  oscPanelEl.style.width = `${clamped}px`;
  resizeCharts();
  syncingWidth = false;
}









