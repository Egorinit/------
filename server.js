const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, '1_min_INJUSDT.csv');
const PUBLIC_DIR = path.join(__dirname, 'public');
const TRADE_FILE_PATTERNS = [
  { regex: /^bt_res_.*\.csv$/i, type: 'bt' },
  { regex: /^orders_.*\.csv$/i, type: 'orders' },
];

let cachedCandles = null;
const cachedTrades = new Map();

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

function loadTrades(preferredFile) {
  const { filename, type } = resolveTradesFile(preferredFile);
  const filePath = path.join(__dirname, filename);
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
      : parseBacktestTrades(lines);

  cachedTrades.set(cacheKey, { mtimeMs: stats.mtimeMs, data });

  return { trades: data, filename };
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
      };
    })
    .filter(Boolean);

  const byParent = new Map();
  orders.forEach((o) => {
    if (!o.parentId) return;
    if (!byParent.has(o.parentId)) byParent.set(o.parentId, []);
    byParent.get(o.parentId).push(o);
  });

  const trades = [];

  orders.forEach((order) => {
    if (order.side !== 'buy') return;
    const exits = (byParent.get(order.id) || []).filter((child) =>
      ['take profit', 'stop loss'].includes(child.type),
    );
    if (!exits.length) return;

    exits.sort((a, b) => a.time - b.time);
    const exit = exits[0];

    const size =
      Number.isFinite(order.size) && order.size > 0 ? order.size : exit.size;
    const profit = Number.isFinite(size)
      ? (exit.price - order.price) * size
      : exit.price - order.price;

    trades.push({
      id: trades.length,
      size: size ?? 0,
      openPrice: order.price,
      closePrice: exit.price,
      openTime: order.time,
      closeTime: exit.time,
      level: order.level || exit.level || null,
      profit,
      exitType: exit.type.toUpperCase(),
      orderId: order.id,
      exitOrderId: exit.id,
    });
  });

  return trades;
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
  if (!str) {
    return null;
  }

  const iso = `${str.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  const epochSeconds = Math.floor(date.getTime() / 1000);

  return Number.isFinite(epochSeconds) ? epochSeconds : null;
}

function resolveTradesFile(preferredFile) {
  const entries = fs
    .readdirSync(__dirname)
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
      const stats = fs.statSync(path.join(__dirname, item.name));
      return { ...item, mtimeMs: stats.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const latest = sorted[0];
  return { filename: latest.name, type: latest.type };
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
