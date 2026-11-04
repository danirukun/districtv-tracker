-- DistrictV detection on stream history (see worker/streams.js MATCHERS).
-- dv_matched_by: 'title' | 'description' | 'none' (fully checked, no match) | NULL (description not checked yet)
ALTER TABLE streams ADD COLUMN is_districtv INTEGER;
ALTER TABLE streams ADD COLUMN dv_matched_by TEXT;
