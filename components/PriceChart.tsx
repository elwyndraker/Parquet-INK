"use client";

import { useEffect, useRef } from "react";
import { AreaSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Price as a soft ink area (the fluid look), volume as bars underneath. Follows light/dark. */
export function PriceChart({ candles }: { candles: Candle[] }) {
  const el = useRef<HTMLDivElement>(null);
  const series = useRef<{ a: ISeriesApi<"Area">; v: ISeriesApi<"Histogram"> } | null>(null);
  const chart = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const paint = () => chart.current?.applyOptions({
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: css("--muted"), fontFamily: "JetBrains Mono, monospace" },
      grid: { vertLines: { visible: false }, horzLines: { color: css("--line") } },
    });
    const c = createChart(el.current, {
      autoSize: true,
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { labelBackgroundColor: "#7132f5" }, horzLine: { labelBackgroundColor: "#7132f5" } },
      localization: { priceFormatter: (p: number) => (p >= 1 ? p.toFixed(4) : p.toPrecision(4)) },
    });
    chart.current = c;
    paint();
    const a = c.addSeries(AreaSeries, { lineColor: "#7132f5", lineWidth: 2, topColor: "rgba(169,139,250,0.45)", bottomColor: "rgba(169,139,250,0.02)" });
    const v = c.addSeries(HistogramSeries, { color: "rgba(169,139,250,0.35)", priceFormat: { type: "volume" }, priceScaleId: "" });
    v.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    series.current = { a, v };
    const mo = new MutationObserver(paint);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => { mo.disconnect(); c.remove(); chart.current = null; series.current = null; };
  }, []);

  useEffect(() => {
    if (!series.current) return;
    series.current.a.setData(candles.map((k) => ({ time: k.time as UTCTimestamp, value: Number.isFinite(k.close) ? k.close : 0 })));
    series.current.v.setData(candles.map((k) => ({ time: k.time as UTCTimestamp, value: Number.isFinite(k.volume) ? Math.min(Math.max(k.volume, 0), 9e13) : 0 })));
  }, [candles]);

  return <div ref={el} style={{ height: 340 }} aria-label="Price chart" role="img" />;
}
