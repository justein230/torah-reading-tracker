-- One counted reading per aliyah, and no repeated hosafah. Repairs any existing rows that would break
-- the two unique indexes below, then creates them. A pre-migration backup is taken automatically.

-- The counted (standard/double_parsha) read of an aliyah is its earliest one: demote any later one...
UPDATE readings SET reading_type = 'additional'
WHERE reading_type IN ('standard', 'double_parsha')
  AND EXISTS (SELECT 1 FROM readings e
              WHERE e.aliyah_id = readings.aliyah_id
                AND (e.date_read < readings.date_read OR (e.date_read = readings.date_read AND e.id < readings.id)));
--> statement-breakpoint
-- ...and promote an earliest read that isn't counted.
UPDATE readings SET reading_type = CASE WHEN pair_id IS NULL THEN 'standard' ELSE 'double_parsha' END
WHERE reading_type = 'additional'
  AND NOT EXISTS (SELECT 1 FROM readings e
                  WHERE e.aliyah_id = readings.aliyah_id
                    AND (e.date_read < readings.date_read OR (e.date_read = readings.date_read AND e.id < readings.id)));
--> statement-breakpoint
-- The same verse range recorded twice on one date is one reading: keep the first entry.
DELETE FROM hosafot_readings
WHERE id NOT IN (SELECT MIN(id) FROM hosafot_readings
                 GROUP BY sefer, chapter_start, verse_start, chapter_end, verse_end, date_read);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_hosafot_readings_range_date` ON `hosafot_readings` (`sefer`,`chapter_start`,`verse_start`,`chapter_end`,`verse_end`,`date_read`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_readings_one_counted` ON `readings` (`aliyah_id`) WHERE reading_type IN ('standard', 'double_parsha');
