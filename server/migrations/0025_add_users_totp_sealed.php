<?php

declare(strict_types=1);

// The second factor's secret, sealed with the server's key in var/ (Account\SecretKey), so that the database and its
// backups don't hold it in the clear. totp_secret, which held it before, is emptied as each secret is sealed.
return [
    'ALTER TABLE users ADD COLUMN totp_sealed VARCHAR(255) NULL',
];
