# Trade Sources

The backend can visualise results from two kinds of CSV files placed in the project root (next to `server.js`). Just drop a file and reload the page – no code edits required.

## Supported file names

| Pattern            | Meaning                          | Notes                         |
|--------------------|----------------------------------|-------------------------------|
| `bt_res_*.csv`     | Ready-made trades export         | Parsed as-is (one row = trade) |
| `orders_*.csv`     | Raw order history (Buy/Sell)     | Converted to trades on the fly |

You can keep multiple files; the app will automatically pick the newest one (by modification time). To request a specific file, call `/api/trades?file=filename.csv`.

## Order-to-trade conversion

When an `orders_*.csv` is detected:

1. Orders are sorted by `filled_at` (fallback: `created_at`).
2. A `Buy` opens a long position; the next `Sell` closes it.
3. Position size is taken from the order (Sell inherits the Buy size if missing).
4. Profit is calculated as `(sellPrice - buyPrice) * size`.
5. Any unmatched orders are ignored with a warning in the server log.

The resulting objects are identical to the classic `bt_res_*` format, so the frontend displays them the same way (entry/exit markers, PnL labels, etc.).

## Workflow

1. Export a CSV from your backtester (either trades or orders) and copy it into the project root.
2. Start/Reload the Node server (`npm start`).
3. Refresh `http://localhost:3000` – the latest file will be reflected on the chart.

That’s it. Keep dropping new files and the viewer will always pick up the most recent snapshot automatically.***
