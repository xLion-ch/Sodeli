<?php

declare(strict_types=1);

// Until when a device's user confirmed it's them, by their password or a passkey (Http\FreshConfirmation): what the
// admin's backup, reset links and removing accounts ask for, so that a device left logged in isn't enough.
return [
    'ALTER TABLE devices ADD COLUMN confirmed_until DATETIME NULL',
];
