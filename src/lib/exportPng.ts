import type { CycleData } from '../types/schema';
import type { ThemeMode } from './theme';
import {
  dayOfWeek,
  formatCycleLabel,
  formatMonthShort,
  formatShortDate,
  type HeatmapCell,
  type OverviewStats,
} from './cycleMath';

interface ExportParams {
  handle: string;
  cycle: CycleData;
  cells: HeatmapCell[];
  stats: OverviewStats;
  theme?: ThemeMode;
}

interface ExportPalette {
  bg: string;
  card: string;
  tile: string;
  border: string;
  borderSubtle: string;
  inkPrimary: string;
  inkMuted: string;
  accent: string;
  future: string;
  heat: readonly [string, string, string, string];
}

const DARK_PALETTE: ExportPalette = {
  bg: '#060607',
  card: '#0E0E11',
  tile: '#141417',
  border: '#27272A',
  borderSubtle: '#1E1E22',
  inkPrimary: '#FAFAFA',
  inkMuted: '#8A8A93',
  accent: '#FFFFFF',
  future: '#0D0D10',
  heat: ['#18181B', '#3F3F46', '#A1A1AA', '#FAFAFA'],
};

const LIGHT_PALETTE: ExportPalette = {
  bg: '#F5F5F7',
  card: '#FFFFFF',
  tile: '#EBEBEF',
  border: '#D4D4D8',
  borderSubtle: '#E4E4E7',
  inkPrimary: '#09090B',
  inkMuted: '#63636B',
  accent: '#09090B',
  future: '#F0F0F3',
  heat: ['#E4E4E7', '#A1A1AA', '#52525B', '#09090B'],
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderRecapHeatmapPng({
  handle,
  cycle,
  cells,
  stats,
  theme = 'dark',
}: ExportParams): Promise<string> {
  const palette = theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
  const logicalW = 1280;
  const logicalH = 680;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas for PNG export.');
  ctx.scale(scale, scale);

  // Canvas background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Main card surface
  const cardX = 56;
  const cardY = 52;
  const cardW = logicalW - 112;
  const cardH = logicalH - 104;
  ctx.fillStyle = palette.card;
  roundRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Geometric 3x3 Just Trace mark
  const markX = cardX + 48;
  const markY = cardY + 46;
  const sq = 8;
  const sqGap = 3;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle =
        row === 2 && col === 2
          ? palette.accent
          : (row === 1 && col === 2) || (row === 2 && col === 1)
            ? palette.heat[1]
            : palette.heat[0];
      roundRect(ctx, markX + col * (sq + sqGap), markY + row * (sq + sqGap), sq, sq, 2);
      ctx.fill();
    }
  }

  // Title header
  const fontStack = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.inkPrimary;
  ctx.font = `600 28px ${fontStack}`;
  ctx.fillText('Just Trace', markX + 44, markY - 3);

  const cycleLabel = formatCycleLabel(cycle.startDate, cycle.endDate);
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `400 15px ${fontStack}`;
  ctx.fillText(
    `${handle}  \u00b7  ${cycleLabel} Recap  \u00b7  ${formatShortDate(cycle.startDate)} to ${formatShortDate(cycle.endDate)}`,
    markX + 44,
    markY + 32
  );

  // 6-stat strip
  const statItems = [
    { label: 'ACTIVE DAYS', value: String(stats.activeDays) },
    { label: 'BEST STREAK', value: `${stats.bestStreak}d` },
    { label: 'TOTAL TRACES', value: String(stats.totalTraces) },
    { label: 'HIGHLIGHTS', value: String(stats.highlights) },
    { label: 'CONSISTENCY', value: `${stats.consistencyPct}%` },
    { label: 'TOP TAG', value: stats.topTag ? stats.topTag.tag : 'None' },
  ];

  const stripY = cardY + 132;
  const tileGap = 14;
  const innerW = cardW - 96;
  const tileW = (innerW - tileGap * 5) / 6;
  const tileH = 88;

  statItems.forEach((item, idx) => {
    const tx = cardX + 48 + idx * (tileW + tileGap);
    ctx.fillStyle = palette.tile;
    roundRect(ctx, tx, stripY, tileW, tileH, 12);
    ctx.fill();
    ctx.strokeStyle = palette.borderSubtle;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `500 11px ${fontStack}`;
    ctx.fillText(item.label, tx + 16, stripY + 18);

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillText(item.value, tx + 16, stripY + 42);
  });

  // Full 365-day heatmap
  const gridLeft = cardX + 48;
  const gridTop = stripY + tileH + 62;
  const leadingBlanks = cells.length > 0 ? dayOfWeek(cells[0].date) : 0;
  const weekCount = Math.ceil((leadingBlanks + cells.length) / 7);
  const cellGap = 4;
  const cellSize = Math.floor((innerW - cellGap * (weekCount - 1)) / weekCount);
  const gridW = weekCount * cellSize + (weekCount - 1) * cellGap;
  const offsetX = gridLeft + Math.floor((innerW - gridW) / 2);

  const monthStarts: { col: number; label: string }[] = [];
  let lastMonth = -1;
  ctx.font = `500 12px ${fontStack}`;

  for (let w = 0; w < weekCount; w++) {
    let drewMonth = false;
    for (let d = 0; d < 7; d++) {
      const idx = w * 7 + d - leadingBlanks;
      if (idx < 0 || idx >= cells.length) continue;
      const cell = cells[idx];
      const cx = offsetX + w * (cellSize + cellGap);
      const cy = gridTop + d * (cellSize + cellGap);

      const m = Number(cell.date.slice(5, 7));
      if (!drewMonth && m !== lastMonth) {
        monthStarts.push({ col: w, label: formatMonthShort(m) });
        lastMonth = m;
        drewMonth = true;
      }

      ctx.fillStyle = cell.isFuture ? palette.future : palette.heat[cell.level];
      roundRect(ctx, cx, cy, cellSize, cellSize, 3);
      ctx.fill();
    }
  }

  ctx.fillStyle = palette.inkMuted;
  for (let i = 0; i < monthStarts.length; i++) {
    const curr = monthStarts[i];
    const next = monthStarts[i + 1];
    if (!next || next.col - curr.col >= 3) {
      const cx = offsetX + curr.col * (cellSize + cellGap);
      ctx.fillText(curr.label, cx, gridTop - 24);
    }
  }

  // Footer & legend
  const footerY = cardY + cardH - 58;
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `400 13px ${fontStack}`;
  ctx.fillText('Local-first annual record  \u00b7  just-trace', cardX + 48, footerY);

  const legendRight = cardX + cardW - 48;
  ctx.textAlign = 'right';
  ctx.fillText('Optimal', legendRight, footerY);
  let lx = legendRight - 64;
  for (let lvl = 3; lvl >= 0; lvl--) {
    ctx.fillStyle = palette.heat[lvl];
    roundRect(ctx, lx - 14, footerY + 1, 14, 14, 3);
    ctx.fill();
    lx -= 20;
  }
  ctx.fillText('Empty', lx - 6, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
}
