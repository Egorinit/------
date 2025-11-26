"""
Генерация тестовых индикаторов на Python в формате CSV (по одному файлу на индикатор).

Формат CSV:
  # id: sma_fast
  # name: SMA Fast
  # type: overlay       (overlay | oscillator)
  # kind: line          (line | histogram | area)
  # color: #34d399      (опционально)
  # description: ...    (опционально)
  # series_id: value    (опционально, id серии)
  YYYY-MM-DD HH:MM:SS,value
  ...

Запуск:
    python indicators/calc_sma_dev.py
"""
from __future__ import annotations

import csv
import math
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "1_min_INJUSDT.csv"
OUTPUT_DIR = ROOT / "indicators"

SMA_SLOW = 50
SMA_FAST = 21
WINDOW = 500
MAX_POINTS = int(os.getenv("MAX_POINTS") or 0)  # 0 = без ограничения


def read_candles(path: Path) -> List[Dict]:
    candles: List[Dict] = []
    with path.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        for row_idx, row in enumerate(reader):
            if not row or len(row) < 7:
                continue
            if row_idx == 0 and row[0] == "":
                # пропускаем заголовок вида ",timestamp,open,..."
                continue
            ts = row[1]
            time = to_epoch(ts)
            if time is None:
                continue
            candles.append(
                {
                    "time": time,
                    "open": float(row[2]),
                    "high": float(row[3]),
                    "low": float(row[4]),
                    "close": float(row[5]),
                    "volume": float(row[6]),
                }
            )
    return candles


def to_epoch(ts: str) -> Optional[int]:
    if not ts:
        return None
    dt = datetime.strptime(ts, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    return int(dt.timestamp())


def calc_sma_and_z(candles: List[Dict], period: int, window: int):
    sma = []
    z_score = [{"time": c["time"], "value": None} for c in candles]

    window_values: List[float] = []
    window_sum = 0.0
    window_sum_sq = 0.0

    rolling_sum = 0.0
    lows = [c["low"] for c in candles]

    for i, candle in enumerate(candles):
        price = candle["low"]
        rolling_sum += price
        if i >= period:
            rolling_sum -= lows[i - period]

        if i >= period - 1:
            avg = rolling_sum / period
            diff = max(0.0, avg - price)
            deviation_pct = (diff / avg) * 100 if avg else 0.0

            sma.append({"time": candle["time"], "value": avg})

            value = 0.0
            if deviation_pct > 0:
                if len(window_values) >= 2:
                    mean = window_sum / len(window_values)
                    var = max(window_sum_sq / len(window_values) - mean * mean, 0.0)
                    std = math.sqrt(var) if var > 0 else 0.0
                    value = (deviation_pct - mean) / std if std > 0 else 0.0

                window_values.append(deviation_pct)
                window_sum += deviation_pct
                window_sum_sq += deviation_pct * deviation_pct

                if len(window_values) > window:
                    removed = window_values.pop(0)
                    window_sum -= removed
                    window_sum_sq -= removed * removed

            z_score[i]["value"] = value if deviation_pct > 0 else 0.0

    return sma, z_score


def calc_sma(candles: List[Dict], period: int) -> List[Dict]:
    values: List[Dict] = []
    window: List[float] = []
    acc = 0.0

    for candle in candles:
        window.append(candle["low"])
        acc += candle["low"]
        if len(window) > period:
            acc -= window.pop(0)
        if len(window) == period:
            values.append({"time": candle["time"], "value": acc / period})
    return values


def build_payload(candles: List[Dict]):
    sma_slow, z_score = calc_sma_and_z(candles, SMA_SLOW, WINDOW)
    sma_fast = calc_sma(candles, SMA_FAST)
    sma_shifted = [{"time": p["time"], "value": p["value"] * 1.002} for p in sma_fast]

    def maybe_trim(data: List[Dict]):
        if MAX_POINTS and len(data) > MAX_POINTS:
            return data[:MAX_POINTS]
        return data

    return [
        {
            "id": "sma_slow",
            "name": "SMA Slow",
            "type": "overlay",
            "description": "Медленная SMA по low.",
            "color": "#facc15",
            "kind": "line",
            "data": maybe_trim(sma_slow),
        },
        {
            "id": "sma_fast",
            "name": "SMA Fast",
            "type": "overlay",
            "description": "Быстрая SMA и её сдвинутая копия для наглядности.",
            "color": "#34d399",
            "kind": "line",
            "data": maybe_trim(sma_fast),
        },
        {
            "id": "sma_fast_shift",
            "name": "SMA Fast Shift",
            "type": "overlay",
            "description": "Сдвиг SMA Fast на 0.2%",
            "color": "#38bdf8",
            "kind": "line",
            "data": maybe_trim(sma_shifted),
        },
        {
            "id": "dev_z",
            "name": "Deviation Z-score",
            "type": "oscillator",
            "description": "Z-score процентов отклонения цены от SMA.",
            "color": "#f43f5e",
            "kind": "line",
            "data": maybe_trim(z_score),
        },
    ]


def write_indicator_csv(indicator: Dict):
    filename = f"{indicator['id']}.csv"
    path = OUTPUT_DIR / filename
    lines = [
        f"# id: {indicator.get('id', '')}",
        f"# name: {indicator.get('name', '')}",
        f"# type: {indicator.get('type', 'overlay')}",
        f"# kind: {indicator.get('kind', 'line')}",
    ]
    if indicator.get("color"):
        lines.append(f"# color: {indicator['color']}")
    if indicator.get("description"):
        lines.append(f"# description: {indicator['description']}")
    lines.append(f"# source: {DATA_FILE.name}")
    lines.append("# series_id: value")

    for point in indicator["data"]:
        ts = datetime.fromtimestamp(point["time"], tz=timezone.utc).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        lines.append(f"{ts},{point['value']}")

    path.write_text("\n".join(lines), encoding="utf-8")
    return path


def main():
    candles = read_candles(DATA_FILE)
    if not candles:
        raise SystemExit("Не удалось прочитать свечи из 1_min_INJUSDT.csv")

    indicators = build_payload(candles)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for indicator in indicators:
        path = write_indicator_csv(indicator)
        print(f"Saved {path}")


if __name__ == "__main__":
    main()
