-- One row. Hirano Kokoro's live participant is the RORO row (avatar /avatars/roro.webp).
-- Stream tw:318220437602 is the only District V broadcast under the stale pid hirano-kokoro.
-- Its YouTube archive is "RO SIGNAL, time to wear your Tinfoil Hats! (again) | DistrictV2"
-- (https://www.youtube.com/watch?v=gvYbwlbr4oM). The other two hirano-kokoro rows are not District V
-- and must stay is_districtv = 0:
--   tw:318247513443  pink vtuber wife competition
--   tw:318252211299  designing a new schedule
-- Confirm the id, then run the UPDATE once with that id as the single bound parameter.
-- Do not run db:sync. Do not update any other row.

SELECT id FROM participants WHERE avatar = '/avatars/roro.webp';

UPDATE streams
SET participant_id = ?1, is_districtv = 1, dv_matched_by = 'title'
WHERE video_id = 'tw:318220437602' AND participant_id = 'hirano-kokoro';
