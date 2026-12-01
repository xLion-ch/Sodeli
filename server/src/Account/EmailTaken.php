<?php

declare(strict_types=1);

namespace Sodeli\Account;

/** Another account has that email address already. */
final class EmailTaken extends \RuntimeException {}
