"""
Быстрая генерация тестовых трейдов из 1_min_INJUSDT.csv.

Логика:
- читаем свечи в порядке времени;
- каждые STEP баров открываем сделку по close, закрываем через HOLD баров по close;
- результат сохраняем в trades_generated.csv в формате:
  entry_time,entry_price,exit_time,exit_price,qty,pnl,orderLinkID,Reason,exitType

Запуск:
    python generate_trades.py
"""
from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "1_min_INJUSDT.csv"
OUT_FILE = ROOT / "trades_generated.csv"

STEP = 40   # каждые STEP баров открываем сделку
HOLD = 15   # закрываем через HOLD баров
QTY = 100   # условный размер


def read_candles(path: Path):
    candles = []
    with path.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        for idx, row in enumerate(reader):
            if not row or len(row) < 6:
                continue
            if idx == 0 and row[0] == "":
                # пропускаем заголовок
                continue
            try:
                ts = row[1]
                dt = datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
                close = float(row[5])
            except Exception:
                continue
            candles.append({"time": dt, "close": close})
    return candles


def generate_trades(candles):
    trades = []
    idx = 0
    trade_id = 1
    while idx + HOLD < len(candles):
        entry = candles[idx]
        exit_ = candles[idx + HOLD]
        pnl = (exit_["close"] - entry["close"]) * QTY
        trades.append(
            {
                "entry_time": entry["time"].strftime("%Y-%m-%d %H:%M:%S"),
                "entry_price": entry["close"],
                "exit_time": exit_["time"].strftime("%Y-%m-%d %H:%M:%S"),
                "exit_price": exit_["close"],
                "qty": QTY,
                "pnl": round(pnl, 2),
                "orderLinkID": f"GEN-{trade_id:03d}",
                "Reason": "auto_gen",
                "exitType": "TP" if pnl >= 0 else "SL",
            }
        )
        trade_id += 1
        idx += STEP
    return trades


def write_trades(path: Path, trades):
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "entry_time",
                "entry_price",
                "exit_time",
                "exit_price",
                "qty",
                "pnl",
                "orderLinkID",
                "Reason",
                "exitType",
            ],
        )
        writer.writeheader()
        writer.writerows(trades)


def main():
    candles = read_candles(DATA_FILE)
    if not candles:
        raise SystemExit("Не удалось прочитать свечи из 1_min_INJUSDT.csv")
    trades = generate_trades(candles)
    write_trades(OUT_FILE, trades)
    print(f"Сгенерировано {len(trades)} трейдов -> {OUT_FILE}")


if __name__ == "__main__":
    main()
