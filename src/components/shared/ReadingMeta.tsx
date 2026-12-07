import { fmtDate } from '../../utils/format.js';

interface ReadingMetaProps {
  /** Omitted on a subcard, whose parent card already shows it. */
  date?: string;
  pseukim: number;
  verseRange?: string;
}

/** A reading card's date and pseukim box: a left column on wide screens, split around the text on narrow ones. */
export function ReadingMeta({ date, pseukim, verseRange }: Readonly<ReadingMetaProps>) {
  return (
    <div className="ri-date-col">
      {date && <div className="ri-date">{fmtDate(date)}</div>}
      <div className="ri-stat-box">
        <div>{pseukim} pseukim</div>
        {verseRange && <div>{verseRange}</div>}
      </div>
    </div>
  );
}
