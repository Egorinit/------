export function calculateIndicators(candles, period, windowSize, hvPeriod) {
  const sma = [];
  const zScore = candles.map((candle) => ({
    time: candle.time,
    value: null,
  }));
  const hvZ = candles.map((candle) => ({
    time: candle.time,
    value: null,
  }));

  const window = [];
  let windowSum = 0;
  let windowSumSquares = 0;
  let rollingSum = 0;

  const retWindow = [];
  let retSum = 0;
  let retSumSquares = 0;

  const hvWindow = [];
  let hvSum = 0;
  let hvSumSquares = 0;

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

    // historical volatility z-score (rolling stdev of log returns)
    if (i >= 1) {
      const prevClose = candles[i - 1].close;
      const currClose = candles[i].close;

      if (prevClose > 0 && currClose > 0) {
        const ret = Math.log(currClose / prevClose);
        retWindow.push(ret);
        retSum += ret;
        retSumSquares += ret * ret;

        if (retWindow.length > hvPeriod) {
          const removed = retWindow.shift();
          retSum -= removed;
          retSumSquares -= removed * removed;
        }

        if (retWindow.length === hvPeriod) {
          const meanRet = retSum / hvPeriod;
          const variance = Math.max(
            retSumSquares / hvPeriod - meanRet * meanRet,
            0,
          );
          const hvStd = Math.sqrt(variance);
          const hvValue = hvStd * Math.sqrt(365) * 100; // annualized %

          hvWindow.push(hvValue);
          hvSum += hvValue;
          hvSumSquares += hvValue * hvValue;

          if (hvWindow.length > windowSize) {
            const removedHv = hvWindow.shift();
            hvSum -= removedHv;
            hvSumSquares -= removedHv * removedHv;
          }

          if (hvWindow.length >= 2) {
            const hvMean = hvSum / hvWindow.length;
            const hvVar = Math.max(
              hvSumSquares / hvWindow.length - hvMean * hvMean,
              0,
            );
            const hvStdWindow = hvVar > 0 ? Math.sqrt(hvVar) : 0;
            const hvZVal =
              hvStdWindow > 0 ? (hvValue - hvMean) / hvStdWindow : 0;
            hvZ[i].value = hvZVal;
          } else {
            hvZ[i].value = 0;
          }
        }
      }
    }
  }

  return { sma, zScore, hvZ };
}
