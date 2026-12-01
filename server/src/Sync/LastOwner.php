<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/** The change would leave a space without an owner, who alone can manage it. */
final class LastOwner extends \RuntimeException {}
