import React from 'react';
import { Box } from '@mantine/core';
import { useApp } from '../context/AppContext.js';
import { useAliyahTooltip, AliyahTooltip, TouchAwareCell, type CellHandlers } from './AliyahTooltip.js';
import { GridLegend } from './GridLegend.js';
import { SeferSection } from './shared/SeferSection.js';
import { ParshaRow } from './shared/ParshaRow.js';
import { aliyahCellStyle, aliyahState, fmtPct, groupBy } from '../utils/format.js';
import { isAliyahRead, isAliyahPartial, isAliyahFuturePartial, countReadAliyot, computePairTotalPseukim, computePairReadPseukim, pairCoveringRows, PAIR_MAFTIR } from '../compute.js';
import type { MappedRow, ParshaPair } from '../types/index.js';
import './Grid.css';

// Aliyot 1–7 make up the counts and pseukim totals. The maftir gets a column but lies inside
// aliyah 7, so counting it would double-count, as in the standard grid.
const COUNTED_ALIYOT = [1, 2, 3, 4, 5, 6, 7];
const COLUMNS        = [...COUNTED_ALIYOT, PAIR_MAFTIR];

interface DoubleCellProps {
  readonly rows: MappedRow[];
  /** Rows whose double-parsha reading also reads this one (combined aliyah 7, for the maftir). */
  readonly coveringRows: MappedRow[];
  readonly color: string;
  readonly pairNameHeb: string;
  readonly pairNameEn: string;
  readonly aliyahNum: number;
  readonly pairTotalPseukim: number;
  readonly showDoublePairTip: (e: React.MouseEvent | React.TouchEvent, heb: string, en: string, num: number, rows: MappedRow[], color: string, pairTotalPseukim: number, coveringRows: MappedRow[]) => void;
  readonly handlers: CellHandlers;
}

function DoubleCell({ rows, coveringRows, color, pairNameHeb, pairNameEn, aliyahNum, pairTotalPseukim, showDoublePairTip, handlers }: DoubleCellProps) {
  const readingRows  = [...rows, ...coveringRows];
  const isReadPast   = isAliyahRead(readingRows);
  const isReadFuture = !isReadPast && readingRows.some(r => r.readAsDouble && r.isReadFuture);
  const hasReread    = isReadPast && readingRows.some(r => r.readAsDouble && r.hasFuture);

  const state = aliyahState({ isReadPast, isReadFuture, partialOrig: isAliyahPartial(rows), futurePartialOrig: isAliyahFuturePartial(rows) });
  const { bg, border, dashed } = aliyahCellStyle(state, color);

  return (
    <TouchAwareCell
      bg={bg} border={border} dashed={dashed}
      onShowTip={e => showDoublePairTip(e, pairNameHeb, pairNameEn, aliyahNum, rows, color, pairTotalPseukim, coveringRows)}
      handlers={handlers}
    >
      {hasReread && <span className="reread-dot" />}
    </TouchAwareCell>
  );
}

function buildPairRows(allRows: MappedRow[]): Record<string, Record<number, MappedRow[]>> {
  const result: Record<string, Record<number, MappedRow[]>> = {};
  for (const r of allRows) {
    if (!r.pairName || r.combinedAliyah === null) continue;
    let caMap = result[r.pairName];
    if (!caMap) { caMap = {}; result[r.pairName] = caMap; }
    let arr = caMap[r.combinedAliyah];
    if (!arr) { arr = []; caMap[r.combinedAliyah] = arr; }
    arr.push(r);
  }
  return result;
}

function buildPairsBySefer(
  pairs: ParshaPair[],
  parshaById: Record<number, string>,
  parshaToSefer: Record<string, string>,
): Map<string, ParshaPair[]> {
  const seferOf = (pair: ParshaPair): string | undefined => {
    const parsha1 = parshaById[pair.parsha1_id];
    return parsha1 ? parshaToSefer[parsha1] : undefined;
  };
  return groupBy(pairs.filter(pair => seferOf(pair) !== undefined), pair => seferOf(pair) as string);
}

export default function DoubleParshaGrid() {
  const { allRows, pairs, parshaById, SEFER_ORDER, SEFER_MAP, TLIT } = useApp();
  const { tip, tipPos, showDoublePairTip, handlers } = useAliyahTooltip();

  const parshaToSefer: Record<string, string> = {};
  for (const r of allRows) parshaToSefer[r.parsha] = r.sefer;

  const pairRows     = buildPairRows(allRows);
  const pairsBySefer = buildPairsBySefer(pairs, parshaById, parshaToSefer);

  return (
    <Box>
      <GridLegend show={['read', 'scheduled', 'reread', 'partial', 'partialFuture', 'unread']} />
      <div className="sefer-grid sefer-grid-rows">
        {SEFER_ORDER.filter(s => pairsBySefer.get(s)?.length).map(s => {
          const seferMeta = SEFER_MAP[s];
          if (!seferMeta) return null;
          const { en, color } = seferMeta;
          const seferPairs = pairsBySefer.get(s) ?? [];

          const totalAliyot  = seferPairs.length * COUNTED_ALIYOT.length;
          const readAliyot   = seferPairs.reduce((sum, pair) => sum + countReadAliyot(pairRows[pair.name] ?? {}, COUNTED_ALIYOT), 0);
          const totalPseukim = seferPairs.reduce((sum, pair) => sum + computePairTotalPseukim(pairRows[pair.name] ?? {}, COUNTED_ALIYOT), 0);
          const readPseukim  = seferPairs.reduce((sum, pair) => sum + computePairReadPseukim(pairRows[pair.name] ?? {}, COUNTED_ALIYOT), 0);
          const aPct         = fmtPct(readAliyot, totalAliyot, 1);

          return (
            <SeferSection
              key={s}
              title={<><span className="hebrew heb" style={{ color }}>{s}</span><span className="eng">{en}</span></>}
              badge={<>{readAliyot}/{totalAliyot} Aliyot &bull; {readPseukim}/{totalPseukim} Pseukim &bull; {aPct}%</>}
              columnKeys={COLUMNS}
              renderColumnLabel={a => a === PAIR_MAFTIR ? 'M' : String(a)}
            >
              {seferPairs.map(pair => {
                const caMap           = pairRows[pair.name] ?? {};
                const pairTotalPs     = computePairTotalPseukim(caMap, COUNTED_ALIYOT);
                const pairReadCount   = countReadAliyot(caMap, COUNTED_ALIYOT);
                const pairPct         = fmtPct(pairReadCount, COUNTED_ALIYOT.length, 0);
                return (
                <ParshaRow
                  key={pair.id}
                  label={<><span className="hebrew heb">{pair.name}</span><span className="eng">{TLIT[pair.name] ?? pair.name_en}</span></>}
                  trailing={
                    <span className="badge" style={{ color: 'var(--text)', fontSize: '0.625rem', whiteSpace: 'nowrap' }}>
                      {pairReadCount}/7 ({pairPct}%)
                    </span>
                  }
                >
                  {COLUMNS.map(ca => (
                    <DoubleCell
                      key={ca}
                      rows={caMap[ca] ?? []}
                      coveringRows={pairCoveringRows(caMap, ca)}
                      color={color}
                      pairNameHeb={pair.name}
                      pairNameEn={pair.name_en}
                      aliyahNum={ca}
                      pairTotalPseukim={pairTotalPs}
                      showDoublePairTip={showDoublePairTip}
                      handlers={handlers}
                    />
                  ))}
                </ParshaRow>
                );
              })}
            </SeferSection>
          );
        })}
      </div>
      <AliyahTooltip tip={tip} pos={tipPos} />
    </Box>
  );
}
