-- Custom SQL migration file, put your code below! --
-- Double-parsha maftir: on a combined Shabbat the maftir is the second parsha's own maftir (aliyah 8),
-- e.g. Vayakhel-Pekudei reads Pekudei's maftir, Exodus 40:34-38. Map it into its pair as combined
-- aliyah 8 so the double-parsha grid, picker and log can show it. The first parsha's maftir is not
-- read in a double week and stays unmapped.
UPDATE aliyot
SET pair_id         = (SELECT pp.id FROM parsha_pairs pp WHERE pp.parsha2_id = aliyot.parsha_id),
    combined_aliyah = 8
WHERE aliyah = 8 AND parsha_id IN (SELECT parsha2_id FROM parsha_pairs);
--> statement-breakpoint
-- Backfill: a second-parsha maftir logged as a standalone reading on a date when the same pair was
-- read as a double becomes part of that double reading.
UPDATE readings
SET reading_type = 'double_parsha',
    pair_id      = (SELECT a.pair_id FROM aliyot a WHERE a.id = readings.aliyah_id)
WHERE reading_type = 'standard'
  AND aliyah_id IN (SELECT a.id FROM aliyot a WHERE a.aliyah = 8 AND a.combined_aliyah = 8)
  AND EXISTS (SELECT 1 FROM readings d
              JOIN aliyot da ON da.id = d.aliyah_id
              WHERE d.date_read    = readings.date_read
                AND d.reading_type = 'double_parsha'
                AND da.pair_id     = (SELECT a.pair_id FROM aliyot a WHERE a.id = readings.aliyah_id));
