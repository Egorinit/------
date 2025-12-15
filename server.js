const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data', 'candles', '1_min_INJUSDT.csv');
const PUBLIC_DIR = path.join(__dirname, 'public');
const INDICATORS_DIR = path.join(__dirname, 'data', 'indicators');
const PNL_FILE = path.join(__dirname, 'data', 'pnl', 'pnl.csv');
const PARAMS_FILE = path.join(__dirname, 'data', 'params', 'params.json');
const TRADES_DIR = path.join(__dirname, 'data', 'trades');
const TRADE_FILE_PATTERNS = [
  { regex: /^bt_res_.*\.csv$/i, type: 'bt' },
  { regex: /^orders_.*\.csv$/i, type: 'orders' },
  { regex: /^trades_.*\.csv$/i, type: 'trades_csv' },
];

let cachedCandles = null;
const cachedTrades = new Map();
const cachedIndicators = new Map();
let cachedPnl = null;
let cachedParams = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith('/api/candles')) {
    return handleCandlesApi(res);
  }

  if (url.pathname.startsWith('/api/trades')) {
    return handleTradesApi(url, res);
  }

  if (url.pathname.startsWith('/api/indicators')) {
    return handleIndicatorsApi(url, res);
  }

  if (url.pathname.startsWith('/api/pnl')) {
    return handlePnlApi(res);
  }

  if (url.pathname.startsWith('/api/params')) {
    return handleParamsApi(res);
  }

  return serveStatic(url, res);
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});

function handleCandlesApi(res) {
  try {
    const data = loadCandles();

    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ candles: data }));
  } catch (error) {
    console.error('[API] Failed to load candles:', error);
    res.writeHead(500, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ error: 'Failed to load candles.' }));
  }
}

function handleTradesApi(url, res) {
  try {
    const preferredFile = url.searchParams.get('file');
    const { trades, filename } = loadTrades(preferredFile);

    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ trades, file: filename }));
  } catch (error) {
    console.error('[API] Failed to load trades:', error);
    res.writeHead(500, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(
      JSON.stringify({
        error: 'Failed to load trades.',
        details: error.message,
      }),
    );
  }
}

function handleIndicatorsApi(url, res) {
  try {
    const preferredFile = url.searchParams.get('file');
    const { indicators, filenames } = loadIndicators(preferredFile);

    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ indicators, files: filenames }));
  } catch (error) {
    console.error('[API] Failed to load indicators:', error);
    res.writeHead(500, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(
      JSON.stringify({
        error: 'Failed to load indicators.',
        details: error.message,
      }),
    );
  }
}

function handlePnlApi(res) {
  try {
    const { pnl, metrics } = loadPnl();

    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ pnl, metrics }));
  } catch (error) {
    console.error('[API] Failed to load pnl:', error);
    res.writeHead(500, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(
      JSON.stringify({
        error: 'Failed to load pnl.',
        details: error.message,
      }),
    );
  }
}

function handleParamsApi(res) {
  try {
    const params = loadParams();
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(JSON.stringify({ params }));
  } catch (error) {
    console.error('[API] Failed to load params:', error);
    res.writeHead(500, { 'Content-Type': MIME_TYPES['.json'] });
    res.end(
      JSON.stringify({
        error: 'Failed to load params.',
        details: error.message,
      }),
    );
  }
}

function serveStatic(url, res) {
  const requestedPath =
    url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
  const filePath = path.join(PUBLIC_DIR, requestedPath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.createReadStream(filePath)
      .on('error', (streamErr) => {
        console.error('[Static] Failed to read file:', streamErr);
        res.writeHead(500);
        res.end('Internal server error');
      })
      .once('open', () => {
        res.writeHead(200, { 'Content-Type': contentType });
      })
      .pipe(res);
  });
}

function loadCandles() {
  if (cachedCandles) {
    return cachedCandles;
  }

  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length && lines[0].startsWith(',')) {
    lines.shift();
  }

  cachedCandles = lines
    .map(parseCsvRow)
    .filter((row) => row !== null);

  return cachedCandles;
}

function loadPnl() {
  if (cachedPnl) {
    return cachedPnl;
  }

  let pnlData = null;
  if (fs.existsSync(PNL_FILE)) {
    pnlData = readPnlCsv(PNL_FILE);
  }

  if (!pnlData) {
    pnlData = generateSyntheticPnl();
    try {
      const header = '#time,value\n';
      const body = pnlData.map((row) => `${row.time},${row.value}`).join('\n');
      fs.writeFileSync(PNL_FILE, header + body, 'utf-8');
    } catch (error) {
      console.warn('[PNL] Failed to persist synthetic pnl:', error.message);
    }
  }

  const metrics = calcPnlMetrics(pnlData);
  cachedPnl = { pnl: pnlData, metrics };
  return cachedPnl;
}

function loadParams() {
  if (cachedParams) return cachedParams;
  let params = null;
  if (fs.existsSync(PARAMS_FILE)) {
    try {
      const raw = fs.readFileSync(PARAMS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.params)) {
        params = parsed.params;
      }
    } catch (error) {
      console.warn('[PARAMS] Failed to read params file, regenerating.', error.message);
    }
  }

  if (!params) {
    params = generateSampleParams();
    try {
      fs.writeFileSync(
        PARAMS_FILE,
        JSON.stringify({ params }, null, 2),
        'utf-8',
      );
    } catch (error) {
      console.warn('[PARAMS] Failed to persist sample params:', error.message);
    }
  }

  cachedParams = params;
  return cachedParams;
}

function loadTrades(preferredFile) {
  const { filename, type } = resolveTradesFile(preferredFile);
  const filePath = path.join(TRADES_DIR, filename);
  const stats = fs.statSync(filePath);
  const cacheKey = `${type}:${filename}`;
  const cached = cachedTrades.get(cacheKey);

  if (cached && cached.mtimeMs === stats.mtimeMs) {
    return { trades: cached.data, filename };
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const data =
    type === 'orders'
      ? parseOrdersToTrades(lines)
      : type === 'trades_csv'
        ? parseTradesCsv(lines)
        : parseBacktestTrades(lines);

  cachedTrades.set(cacheKey, { mtimeMs: stats.mtimeMs, data });

  return { trades: data, filename };
}

function loadIndicators(preferredFile) {
  const resolved = resolveIndicatorFiles(preferredFile);
  if (!resolved.length) {
    return { indicators: [], filenames: [] };
  }

  const result = [];
  const usedFiles = [];

  resolved.forEach(({ name, kind }) => {
    const filename = name;
    const filePath = path.join(INDICATORS_DIR, filename);
    const stats = fs.statSync(filePath);
    const cacheKey = `ind:${filename}`;
    const cached = cachedIndicators.get(cacheKey);

    if (cached && cached.mtimeMs === stats.mtimeMs) {
      result.push(...cached.data);
      usedFiles.push(filename);
      return;
    }

    let indicators = [];
    if (kind === 'json') {
      indicators = readIndicatorsJson(filePath, filename);
    } else if (kind === 'csv') {
      const parsed = readIndicatorCsv(filePath, filename);
      if (parsed) {
        indicators.push(parsed);
      }
    }

    cachedIndicators.set(cacheKey, { mtimeMs: stats.mtimeMs, data: indicators });
    result.push(...indicators);
    usedFiles.push(filename);
  });

  return { indicators: result, filenames: usedFiles };
}

function parseCsvRow(line) {
  const parts = line.split(',');
  if (parts.length < 7) {
    return null;
  }

  const [, timestamp, open, high, low, close, volume] = parts;
  const time = parseTimestamp(timestamp);

  if (!time) {
    return null;
  }

  return {
    time,
    open: Number(open),
    high: Number(high),
    low: Number(low),
    close: Number(close),
    volume: Number(volume),
  };
}

function parseBacktestTrades(lines) {
  if (lines.length) {
    lines.shift();
  }

  return lines.map(parseBacktestTradeRow).filter((trade) => trade !== null);
}

function parseBacktestTradeRow(line) {
  const parts = line.split(',');
  if (parts.length < 9) {
    return null;
  }

  const [
    id,
    size,
    openPrice,
    closePrice,
    openTime,
    closeTime,
    level,
    profit,
    exitType,
  ] = parts;

  const openTimestamp = parseTimestamp(openTime);
  const closeTimestamp = parseTimestamp(closeTime);

  if (!openTimestamp || !closeTimestamp) {
    return null;
  }

  return {
    id: Number(id),
    size: Number(size),
    openPrice: Number(openPrice),
    closePrice: Number(closePrice),
    openTime: openTimestamp,
    closeTime: closeTimestamp,
    level: level || null,
    profit: Number(profit),
    exitType: exitType || '',
  };
}

function parseOrdersToTrades(lines) {
  if (!lines.length) {
    return [];
  }

  const header = lines.shift().split(',');
  const hasNewFormat = header.some(
    (col) => col && col.trim().toLowerCase() === 'order_type',
  );

  if (hasNewFormat) {
    return parseOrdersV2(lines, header);
  }

  return parseOrdersV1(lines, header);
}

function parseOrdersV2(lines, header) {
  const idx = columnIndexFactory(header);

  const orders = lines
    .map((line) => {
      const parts = line.split(',');
      const id = getColumn(parts, idx('order_id'));
      const parentId = getColumn(parts, idx('parent_order_id')) || null;
      const typeRaw = (getColumn(parts, idx('order_type')) || '').toLowerCase();
      const sideRaw = (getColumn(parts, idx('side')) || '').toLowerCase();
      const price = Number(getColumn(parts, idx('price')));
      const size = Number(getColumn(parts, idx('size')));
      const level = getColumn(parts, idx('lvl')) || null;
      const ts =
        getColumn(parts, idx('filled_at')) ||
        getColumn(parts, idx('created_at')) ||
        null;
      const time = parseTimestamp(ts);

      if (!id || !time || !Number.isFinite(price) || !sideRaw) return null;

      return {
        id,
        parentId,
        type: typeRaw,
        side: sideRaw,
        price,
        size: Number.isFinite(size) ? size : null,
        level,
        time,
        closed: false,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);

  const openById = new Map();
  const openQueue = [];

  const trades = [];

  orders.forEach((order) => {
    if (order.side === 'buy') {
      openById.set(order.id, order);
      openQueue.push(order);
      return;
    }

    if (order.side !== 'sell') {
      return;
    }

    let entry = null;

    if (order.parentId && openById.has(order.parentId)) {
      entry = openById.get(order.parentId);
    } else {
      entry = openQueue.find((candidate) => candidate && !candidate.closed);
    }

    if (!entry) {
      console.warn(
        `[OrdersV2] Sell ${order.id} at ${order.time} without matching buy`,
      );
      return;
    }

    entry.closed = true;
    openById.delete(entry.id);

    const size =
      Number.isFinite(order.size) && order.size > 0
        ? order.size
        : entry.size;
    const profit = Number.isFinite(size)
      ? (order.price - entry.price) * size
      : order.price - entry.price;

    trades.push({
      id: trades.length,
      size: size ?? 0,
      openPrice: entry.price,
      closePrice: order.price,
      openTime: entry.time,
      closeTime: order.time,
      level: entry.level || order.level || null,
      profit,
      exitType: (order.type || 'orders_v2').toUpperCase(),
      orderId: entry.id,
      exitOrderId: order.id,
    });
  });

  return trades;
}

function readPnlCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith('#'));

  const data = lines
    .map((line) => {
      const [timeStr, valueStr] = line.split(',').map((p) => p.trim());
      const time = parseTimestamp(timeStr);
      const value = Number(valueStr);
      if (!time || !Number.isFinite(value)) return null;
      return { time, value };
    })
    .filter(Boolean);

  return data.length ? data : null;
}

function generateSyntheticPnl() {
  const candles = loadCandles();
  if (!candles.length) return [];
  let balance = 10000;
  const data = [];
  candles.forEach((candle) => {
    const roll = Math.random();
    if (roll < 0.33) balance += 20;
    else if (roll > 0.66) balance -= 10;
    data.push({ time: candle.time, value: Number(balance.toFixed(2)) });
  });
  return data;
}

function calcPnlMetrics(series) {
  if (!Array.isArray(series) || !series.length) {
    return {};
  }
  const values = series.map((p) => p.value);
  const start = values[0];
  const end = values[values.length - 1];
  const totalReturn = start !== 0 ? ((end - start) / start) * 100 : 0;

  let peak = values[0];
  let maxDd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    const dd = peak > 0 ? ((peak - v) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  const returns = [];
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    const curr = values[i];
    if (prev !== 0) {
      returns.push((curr - prev) / prev);
    }
  }
  const mean =
    returns.reduce((sum, r) => sum + r, 0) / (returns.length || 1);
  const variance =
    returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) /
    (returns.length || 1);
  const std = Math.sqrt(variance);
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(1440) : 0; // scale per minute -> daily

  return {
    start,
    end,
    totalReturn: Number(totalReturn.toFixed(2)),
    maxDrawdown: Number(maxDd.toFixed(2)),
    sharpe: Number(sharpe.toFixed(2)),
  };
}

function generateSampleParams() {
  return [
    {
      name: 'Период SMA',
      value: 50,
      type: 'number',
      description: 'Длина скользящей средней для расчёта сигнала',
    },
    {
      name: 'Stop Loss',
      value: '0.6%',
      type: 'percent',
      description: 'Фиксированный стоп от цены входа',
    },
    {
      name: 'Take Profit',
      value: '1.2%',
      type: 'percent',
      description: 'Фиксированный тейк от цены входа',
    },
    {
      name: 'Режим',
      value: 'Long only',
      type: 'enum',
      description: 'Варианты: long / short / both',
    },
    {
      name: 'Макс. позиций',
      value: 3,
      type: 'number',
      description: 'Одновременное количество позиций',
    },
  ];
}

function parseOrdersV1(lines, header) {
  const columnIndex = (name) =>
    header.findIndex(
      (col) => col && col.trim().toLowerCase() === name.toLowerCase(),
    );

  const indexes = {
    side: columnIndex('side'),
    price: columnIndex('price'),
    size: columnIndex('size'),
    filledAt: columnIndex('filled_at'),
    createdAt: columnIndex('created_at'),
    level: columnIndex('lvl'),
  };

  const orders = lines
    .map((line) => parseOrderRow(line, indexes))
    .filter((order) => order !== null)
    .sort((a, b) => a.time - b.time);

  const trades = [];
  let openPosition = null;

  orders.forEach((order, idx) => {
    if (order.side === 'buy') {
      openPosition = order;
      return;
    }

    if (order.side === 'sell' && openPosition) {
      const size =
        Number.isFinite(order.size) && order.size > 0
          ? order.size
          : openPosition.size;
      const profit = Number.isFinite(size)
        ? (order.price - openPosition.price) * size
        : order.price - openPosition.price;

      trades.push({
        id: trades.length,
        size: size ?? 0,
        openPrice: openPosition.price,
        closePrice: order.price,
        openTime: openPosition.time,
        closeTime: order.time,
        level: openPosition.level || order.level || null,
        profit,
        exitType: 'orders_csv',
      });

      openPosition = null;
      return;
    }

    if (!openPosition && order.side === 'sell') {
      console.warn(
        `[Orders] Sell without matching buy at ${order.time} (index ${idx})`,
      );
    }
  });

  return trades;
}
function parseTimestamp(str) {
  if (str === undefined || str === null) return null;
  if (typeof str === 'number') return Math.floor(str);
  const s = String(str).trim();
  if (!s) return null;
  // epoch seconds as string
  if (/^\d+$/.test(s)) {
    return Number(s);
  }
  // dd.mm.yyyy HH:MM:SS
  const dm = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  if (dm) {
    const [, d, m, y, hh, mm, ss] = dm;
    const iso = `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}:${ss}Z`;
    const date = new Date(iso);
    const epochSeconds = Math.floor(date.getTime() / 1000);
    return Number.isFinite(epochSeconds) ? epochSeconds : null;
  }
  // fallback ISO-ish
  const iso = `${s.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  const epochSeconds = Math.floor(date.getTime() / 1000);
  return Number.isFinite(epochSeconds) ? epochSeconds : null;
}

function resolveTradesFile(preferredFile) {
  if (!fs.existsSync(TRADES_DIR)) {
    throw new Error('Trades directory not found.');
  }

  const entries = fs
    .readdirSync(TRADES_DIR)
    .map((name) => {
      const pattern = TRADE_FILE_PATTERNS.find((item) =>
        item.regex.test(name),
      );
      return pattern ? { name, type: pattern.type } : null;
    })
    .filter(Boolean);

  if (entries.length === 0) {
    throw new Error('No trade CSV files found (bt_res_* or orders_*).');
  }

  if (preferredFile) {
    const normalized = entries.find(
      (item) => item.name.toLowerCase() === preferredFile.toLowerCase(),
    );
    if (!normalized) {
      throw new Error(`Trade file "${preferredFile}" not found.`);
    }
    return { filename: normalized.name, type: normalized.type };
  }

  const sorted = entries
    .map((item) => {
      const stats = fs.statSync(path.join(TRADES_DIR, item.name));
      return { ...item, mtimeMs: stats.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const latest = sorted[0];
  return { filename: latest.name, type: latest.type };
}

function resolveIndicatorFile(preferredFile) {
  if (!fs.existsSync(INDICATORS_DIR)) {
    return null;
  }

  const entries = fs
    .readdirSync(INDICATORS_DIR)
    .filter((name) => name.toLowerCase().endsWith('.json'));

  if (!entries.length) {
    return null;
  }

  if (preferredFile) {
    const normalized = entries.find(
      (item) => item.toLowerCase() === preferredFile.toLowerCase(),
    );
    if (!normalized) {
      throw new Error(`Indicator file "${preferredFile}" not found.`);
    }
    return { filename: normalized };
  }

  const sorted = entries
    .map((name) => {
      const stats = fs.statSync(path.join(INDICATORS_DIR, name));
      return { name, mtimeMs: stats.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  return { filename: sorted[0].name };
}

function parseOrderRow(line, indexes) {
  const parts = line.split(',');
  const sideRaw = getColumn(parts, indexes.side);
  const price = Number(getColumn(parts, indexes.price));
  const size = Number(getColumn(parts, indexes.size));
  const level = getColumn(parts, indexes.level) || null;
  const timestamp =
    getColumn(parts, indexes.filledAt) ||
    getColumn(parts, indexes.createdAt) ||
    null;
  const time = parseTimestamp(timestamp);

  if (!sideRaw || !time || !Number.isFinite(price)) {
    return null;
  }

  const side = sideRaw.toLowerCase();
  if (side !== 'buy' && side !== 'sell') {
    return null;
  }

  return {
    side,
    price,
    size: Number.isFinite(size) ? size : null,
    level,
    time,
  };
}

function getColumn(parts, idx) {
  if (idx == null || idx === -1) {
    return null;
  }
  return parts[idx] ? parts[idx].trim() : null;
}

function columnIndexFactory(header) {
  const lookup = new Map(
    header.map((col, i) => [col ? col.trim().toLowerCase() : '', i]),
  );
  return (name) => {
    const idx = lookup.get(name.toLowerCase());
    return typeof idx === 'number' ? idx : -1;
  };
}

function parseTradesCsv(lines) {
  const trades = [];
  lines.forEach((line, idx) => {
    if (!line || line.startsWith('#')) return;
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 9) return;

    // detect header row
    if (idx === 0 && parts[0].toLowerCase().includes('entry')) {
      return;
    }

    const [
      entryTime,
      entryPrice,
      exitTime,
      exitPrice,
      qty,
      pnl,
      orderLinkId,
      reason,
      exitType,
    ] = parts;

    const openTime = parseTimestamp(entryTime);
    const closeTime = parseTimestamp(exitTime);
    if (!openTime || !closeTime) return;

    trades.push({
      id: trades.length,
      size: Number(qty),
      openPrice: Number(entryPrice),
      closePrice: Number(exitPrice),
      openTime,
      closeTime,
      profit: Number(pnl),
      level: reason || null,
      exitType: exitType || '',
      orderId: orderLinkId || null,
    });
  });

  return trades;
}

function readIndicatorsJson(filePath, filename) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in indicators file "${filename}"`);
  }

  return Array.isArray(parsed?.indicators) ? parsed.indicators : [];
}

function readIndicatorCsv(filePath, filename) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const meta = {};
  const data = [];

  lines.forEach((line) => {
    if (line.startsWith('#')) {
      const match = line.slice(1).split(':');
      if (match.length >= 2) {
        const key = match[0].trim().toLowerCase();
        const value = match.slice(1).join(':').trim();
        meta[key] = value;
      }
      return;
    }

    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 2) return;
    const [timeStr, valueStr] = parts;
    const time = parseTimestamp(timeStr);
    if (!time) return;
    const value = Number(valueStr);
    if (!Number.isFinite(value)) return;
    data.push({ time, value });
  });

  if (!data.length) return null;

  const indicatorId = meta.id || path.basename(filename, path.extname(filename));
  const name = meta.name || indicatorId;
  const type = (meta.type || 'overlay').toLowerCase();
  const color = meta.color || undefined;
  const description = meta.description || undefined;
  const kind = meta.kind || 'line';
  const seriesId = meta.series_id || 'value';

  return {
    id: indicatorId,
    name,
    type,
    description,
    series: [
      {
        id: seriesId,
        kind,
        color,
        data,
      },
    ],
  };
}

function resolveIndicatorFiles(preferredFile) {
  if (!fs.existsSync(INDICATORS_DIR)) {
    return [];
  }

  const entries = fs
    .readdirSync(INDICATORS_DIR)
    .map((name) => {
      const ext = path.extname(name).toLowerCase();
      if (ext === '.json') return { name, kind: 'json' };
      if (ext === '.csv') return { name, kind: 'csv' };
      return null;
    })
    .filter(Boolean);

  if (!entries.length) {
    return [];
  }

  if (preferredFile) {
    const normalized = entries.find(
      (item) => item.name.toLowerCase() === preferredFile.toLowerCase(),
    );
    if (!normalized) {
      throw new Error(`Indicator file "${preferredFile}" not found.`);
    }
    return [normalized];
  }

  return entries
    .map((item) => {
      const stats = fs.statSync(path.join(INDICATORS_DIR, item.name));
      return { ...item, mtimeMs: stats.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}
