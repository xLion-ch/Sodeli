<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Mail\Language;

/**
 * What the server reads of an account's settings, which the app keeps as one record of type "settings" in the
 * account's personal space (app/src/store/accountSettings.ts): whether its tasks' reminders come by email too
 * (`emailReminders`, off unless set), and the language its devices last used (`language`), which emails are written in.
 */
final readonly class AccountSettings
{
    public function __construct(private \PDO $pdo) {}

    /** The language of the user's emails, or null where their settings name none. */
    public function language(int $userId): ?string
    {
        $statement = $this->pdo->prepare(
            "SELECT r.fields FROM spaces s JOIN records r ON r.space_id = s.id AND r.id = 'settings' AND r.type = 'settings' WHERE s.personal_of = ?",
        );
        $statement->execute([$userId]);
        $fields = self::fields($statement->fetchColumn());

        return is_string($fields['language'] ?? null) ? Language::of($fields['language']) : null;
    }

    /**
     * The space's members who want their reminders by email.
     *
     * @return list<array{email: string, name: string, language: string}>
     */
    public function emailReminderRecipients(string $spaceId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT u.email, u.name, r.fields FROM space_members m JOIN users u ON u.id = m.user_id'
            . ' JOIN spaces p ON p.personal_of = u.id'
            . " JOIN records r ON r.space_id = p.id AND r.id = 'settings' AND r.type = 'settings'"
            . ' WHERE m.space_id = ? ORDER BY u.id',
        );
        $statement->execute([$spaceId]);
        $recipients = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['email']) && is_string($row['name']));
            $fields = self::fields($row['fields']);
            if (($fields['emailReminders'] ?? false) === true) {
                $recipients[] = ['email' => $row['email'], 'name' => $row['name'], 'language' => Language::of($fields['language'] ?? null)];
            }
        }

        return $recipients;
    }

    /** @return array<mixed> */
    private static function fields(mixed $json): array
    {
        $fields = is_string($json) ? json_decode($json, true) : null;

        return is_array($fields) ? $fields : [];
    }
}
