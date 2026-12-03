<?php

declare(strict_types=1);

namespace Sodeli\Http;

/**
 * Work whose time mustn't show in the answer's, such as an email that goes only where an account exists: done after
 * the response where PHP can end it first (PHP-FPM's fastcgi_finish_request(), LiteSpeed's
 * litespeed_finish_request()), else at once, with the answer held back to EVEN_SECONDS. The front controller runs
 * what waits once the app answered (bootstrap.php).
 */
final class AfterResponse
{
    /** How long an answer takes at least where nothing can wait for after it: as long as an email takes, mostly. */
    public const float EVEN_SECONDS = 3.0;

    /** @var list<\Closure(): void> */
    private array $tasks = [];

    private readonly bool $detaches;

    /** @param bool|null $detaches whether PHP can end a response first; null to ask PHP */
    public function __construct(?bool $detaches = null, private readonly float $evenSeconds = self::EVEN_SECONDS)
    {
        $this->detaches = $detaches ?? (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request'));
    }

    /**
     * Runs `$task`, or nothing, so that answering takes as long either way: after the response, or now, holding the
     * answer back until `$evenSeconds` past `$started` (microtime(true)).
     *
     * @param (\Closure(): void)|null $task
     */
    public function evenly(?\Closure $task, float $started): void
    {
        if ($this->detaches) {
            if ($task !== null) {
                $this->tasks[] = $task;
            }

            return;
        }
        if ($task !== null) {
            $this->attempt($task);
        }
        $left = $started + $this->evenSeconds - microtime(true);
        if ($left > 0) {
            usleep((int) ($left * 1_000_000));
        }
    }

    /** Ends the response, if anything waits, and does it. */
    public function run(): void
    {
        if ($this->tasks === []) {
            return;
        }
        ignore_user_abort(true);
        if (function_exists('fastcgi_finish_request')) {
            fastcgi_finish_request();
        } elseif (function_exists('litespeed_finish_request')) {
            litespeed_finish_request();
        }
        $tasks = $this->tasks;
        $this->tasks = [];
        foreach ($tasks as $task) {
            $this->attempt($task);
        }
    }

    /** @param \Closure(): void $task */
    private function attempt(\Closure $task): void
    {
        try {
            $task();
        } catch (\Throwable $exception) {
            error_log("Sodeli: after the response: {$exception}");
        }
    }
}
