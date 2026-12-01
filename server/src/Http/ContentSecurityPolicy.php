<?php

declare(strict_types=1);

namespace Sodeli\Http;

/**
 * The app page's Content Security Policy. The single-file build inlines its script, so the policy allows exactly that
 * script by its SHA-256, and nothing else. Mantine adds <style> tags at runtime, hence 'unsafe-inline' for styles.
 *
 * Keep in step with app/electron/csp.ts, which builds the same policy for the desktop app.
 */
final class ContentSecurityPolicy
{
    public static function forPage(string $html): string
    {
        $hashes = [];
        foreach (self::inlineScripts($html) as $script) {
            if ($script !== '') {
                $hashes[] = "'sha256-" . base64_encode(hash('sha256', $script, true)) . "'";
            }
        }
        $scripts = $hashes === [] ? "'none'" : implode(' ', array_unique($hashes));

        return implode('; ', [
            "default-src 'self'",
            "script-src {$scripts}",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "media-src 'self' blob:",
            "font-src 'self' data:",
            "connect-src 'self'",
            "worker-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
            "frame-ancestors 'none'",
        ]);
    }

    /**
     * The contents of the page's <script> tags. The first "</script>" ends a script: the build escapes the ones inside
     * its code as "<\/script>". Found by searching, not by a regular expression, which gives up on a script of
     * megabytes (pcre.backtrack_limit) and would leave the page without any.
     *
     * @return list<string>
     */
    private static function inlineScripts(string $html): array
    {
        $scripts = [];
        $offset = 0;
        while (($start = stripos($html, '<script', $offset)) !== false) {
            $after = $html[$start + 7] ?? '';
            $open = strpos($html, '>', $start);
            if ($open === false) {
                break;
            }
            if ($after !== '>' && !ctype_space($after)) {
                $offset = $open + 1;
                continue;
            }
            $close = stripos($html, '</script>', $open + 1);
            if ($close === false) {
                break;
            }
            $scripts[] = substr($html, $open + 1, $close - $open - 1);
            $offset = $close + 9;
        }

        return $scripts;
    }
}
