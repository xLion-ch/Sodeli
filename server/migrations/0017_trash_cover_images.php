<?php

declare(strict_types=1);

// Pages have no covers any more: the images that only pages' covers used go into the file trash, with the page as
// the record that last held them (restored, one goes at that page's end), and are deleted after files.trash_days like
// any other. An image still used elsewhere stays: in another record's fields or a version's snapshot, covers left out.
// LIKE's "_" matches any character, so an id with one may keep a file it needn't, never trash one in use. A record or a
// snapshot that isn't JSON counts as using every file it names.
return [
    "UPDATE files f JOIN records r ON r.space_id = f.space_id AND r.type = 'page'"
    . " AND JSON_UNQUOTE(JSON_EXTRACT(r.fields, '$.cover')) = CONCAT('sodeli-file:', f.id)"
    . " SET f.trashed_at = UTC_TIMESTAMP(), f.last_record_id = r.id, f.last_record_type = 'page'"
    . ' WHERE f.trashed_at IS NULL'
    . ' AND NOT EXISTS (SELECT 1 FROM records o WHERE o.space_id = f.space_id'
    . " AND COALESCE(JSON_REMOVE(o.fields, '$.cover'), o.fields) LIKE CONCAT('%sodeli-file:', f.id, '%'))"
    . ' AND NOT EXISTS (SELECT 1 FROM versions v WHERE v.space_id = f.space_id'
    . " AND COALESCE(JSON_REMOVE(v.snapshot, '$.cover'), v.snapshot) LIKE CONCAT('%sodeli-file:', f.id, '%'))",
];
