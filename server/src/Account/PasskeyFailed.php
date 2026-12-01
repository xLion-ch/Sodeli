<?php

declare(strict_types=1);

namespace Sodeli\Account;

/** A passkey ceremony that didn't check out: an unknown or used challenge, an unknown passkey, a bad signature. */
final class PasskeyFailed extends \RuntimeException {}
