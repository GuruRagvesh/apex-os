/**
 * Geometry of the Stage movement heatmap, in CSS pixels. The CSS module draws the same numbers (the first column, the 56 x 44
 * cells, the 3px spacing and the 6px radius), and the table width is DERIVED from the real stage count here, never a fixed
 * minimum: a matrix with fewer stages is narrower, and it scrolls inside its own container only when it is wider than the room.
 */
export const HEATMAP_LABEL_COLUMN = 104;
export const HEATMAP_CELL_WIDTH = 56;
export const HEATMAP_CELL_HEIGHT = 44;
export const HEATMAP_GAP = 3;
export const HEATMAP_RADIUS = 6;

/** Columns in the table: the stage-name column, one per stage, and "Total out". */
export function heatmapColumnCount(stageCount: number): number {
  return 1 + stageCount + 1;
}

/**
 * label + (stages + Total out) x cell + (columns + 1) x gap. The table is `border-collapse: separate`, so the spacing falls
 * between columns and at both outer edges. 17 stages: 104 + 18 x 56 + 20 x 3 = 1172.
 */
export function heatmapTableWidth(stageCount: number): number {
  const dataColumns = stageCount + 1;
  return HEATMAP_LABEL_COLUMN + dataColumns * HEATMAP_CELL_WIDTH + (heatmapColumnCount(stageCount) + 1) * HEATMAP_GAP;
}

/** Share of the strongest colour for a non-zero cell (never fully pale, so a single movement stays visible). */
export function heatmapIntensity(count: number, max: number): number {
  if (!count || max <= 0) return 0;
  return Math.round((0.16 + (count / max) * 0.84) * 100);
}

/** Above this share the fill is strong enough that the inverse text colour reads better than the normal one. */
export const HEATMAP_STRONG_FROM = 90;
