<?php

declare(strict_types=1);

namespace Sodeli\Push;

use Sodeli\Account\AccountSettings;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Mailer;
use Sodeli\Sync\Encryption;

/**
 * Sends the reminders that are due, as Web Push, to every device of the task's space's members that subscribed. A
 * reminder more than a day late (the cron stopped for a while) is dropped rather than sent; one of a page in the
 * trash too. A subscription the push service no longer knows (404, 410) is deleted. Members who asked for their
 * reminders by email in their settings get an email too, where config.php sends emails. A task of an encrypted space
 * is sent with its text sealed, which the service worker opens, and emailed without it.
 */
final readonly class ReminderSender
{
    /** At most this many reminders a run: the next run sends the rest. */
    public const int BATCH = 100;

    private const int LATE = 86_400_000;

    public function __construct(
        private Reminders $reminders,
        private Subscriptions $subscriptions,
        private WebPush $push,
        private PushTransport $transport,
        private Mailer $mailer,
        private AccountSettings $settings,
    ) {}

    /**
     * `$subject` is the server's origin, VAPID's subject and the start of the emails' links.
     *
     * @return array{reminders: int, sent: int, failed: int, emailed: int}
     */
    public function run(int $now, string $subject): array
    {
        $result = ['reminders' => 0, 'sent' => 0, 'failed' => 0, 'emailed' => 0];
        foreach ($this->reminders->claimDue($now, self::BATCH) as $reminder) {
            if ($reminder['remindAt'] < $now - self::LATE) {
                continue;
            }
            $title = $this->reminders->pageTitle($reminder['space'], $reminder['page']);
            if ($title === null) {
                continue;
            }
            $result['reminders']++;
            // An encrypted space's: its title is sealed too, and the text only the devices open.
            $sealed = $reminder['sealed'] !== null || Encryption::isSealed($title);
            $url = "/spaces/{$reminder['space']}/pages/{$reminder['page']}";
            $tag = "{$reminder['space']}:{$reminder['record']}";
            $payload = (string) json_encode($sealed ? [
                'sealed' => $reminder['sealed'],
                'space' => $reminder['space'],
                'record' => $reminder['record'],
                'url' => $url,
                'tag' => $tag,
            ] : [
                'title' => $reminder['text'] !== '' ? $reminder['text'] : $title,
                'body' => $reminder['text'] !== '' ? $title : '',
                'url' => $url,
                'tag' => $tag,
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            foreach ($this->subscriptions->ofSpace($reminder['space']) as $subscription) {
                $request = $this->push->request($subscription, $payload, $subject, intdiv($now, 1000));
                $status = $this->transport->send($request['url'], $request['headers'], $request['body']);
                if ($status >= 200 && $status < 300) {
                    $result['sent']++;
                } else {
                    $result['failed']++;
                    if ($status === 404 || $status === 410) {
                        $this->subscriptions->delete($subscription->deviceId);
                    }
                }
            }
            if ($this->mailer->enabled()) {
                $link = $subject . $url;
                foreach ($this->settings->emailReminderRecipients($reminder['space']) as $recipient) {
                    $message = $sealed
                        ? Emails::sealedReminder($recipient['language'], $recipient['email'], $recipient['name'], $link)
                        : Emails::reminder($recipient['language'], $recipient['email'], $recipient['name'], $reminder['text'], $title, $link);
                    if ($this->mailer->send($message)) {
                        $result['emailed']++;
                    }
                }
            }
        }

        return $result;
    }
}
