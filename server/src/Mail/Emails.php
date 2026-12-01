<?php

declare(strict_types=1);

namespace Sodeli\Mail;

/**
 * The server's emails, in the app's four languages: an invitation's link, a space shared with someone, and a task's
 * reminder. Plain text, with the values they name in braces.
 */
final class Emails
{
    private const array TEXTS = [
        'en' => [
            'invitation.subject' => '{name} invites you to Sodeli',
            'invitation.body' => "Hello\n\n{name} invites you to Sodeli, for pages, notes and databases, on {server}.\n\nMake your account with this link within {days} days. It works once:\n{url}\n",
            'shared.subject' => '{name} shared “{space}” with you',
            'shared.body' => "Hello {recipient}\n\n{name} shared the space “{space}” with you in Sodeli, as {role}. It appears in the sidebar with your next sync:\n{url}\n",
            'reminder.subject' => 'Reminder: {task}',
            'reminder.body' => "{task}\n\nIn “{page}”:\n{url}\n\nYou get reminders by email as Sodeli's settings say (Reminders).\n",
            'role.owner' => 'an owner',
            'role.editor' => 'an editor',
            'role.reader' => 'a reader',
            'untitled' => 'Untitled',
        ],
        'de' => [
            'invitation.subject' => '{name} lädt dich zu Sodeli ein',
            'invitation.body' => "Hallo\n\n{name} lädt dich zu Sodeli ein, für Seiten, Notizen und Datenbanken, auf {server}.\n\nErstelle dein Konto innert {days} Tagen mit diesem Link. Er funktioniert einmal:\n{url}\n",
            'shared.subject' => '{name} hat «{space}» mit dir geteilt',
            'shared.body' => "Hallo {recipient}\n\n{name} hat den Bereich «{space}» in Sodeli mit dir geteilt, als {role}. Er erscheint mit deiner nächsten Synchronisierung in der Seitenleiste:\n{url}\n",
            'reminder.subject' => 'Erinnerung: {task}',
            'reminder.body' => "{task}\n\nIn «{page}»:\n{url}\n\nDu erhältst Erinnerungen per E-Mail, wie es in Sodelis Einstellungen steht (Erinnerungen).\n",
            'role.owner' => 'Besitzer',
            'role.editor' => 'Bearbeiter',
            'role.reader' => 'Leser',
            'untitled' => 'Ohne Titel',
        ],
        'fr' => [
            'invitation.subject' => '{name} vous invite sur Sodeli',
            'invitation.body' => "Bonjour\n\n{name} vous invite sur Sodeli, pour des pages, des notes et des bases de données, sur {server}.\n\nCréez votre compte avec ce lien d'ici {days} jours. Il ne fonctionne qu'une fois :\n{url}\n",
            'shared.subject' => '{name} a partagé « {space} » avec vous',
            'shared.body' => "Bonjour {recipient}\n\n{name} a partagé l'espace « {space} » avec vous dans Sodeli, en tant que {role}. Il apparaît dans la barre latérale à votre prochaine synchronisation :\n{url}\n",
            'reminder.subject' => 'Rappel : {task}',
            'reminder.body' => "{task}\n\nDans « {page} » :\n{url}\n\nVous recevez des rappels par e-mail selon les réglages de Sodeli (Rappels).\n",
            'role.owner' => 'propriétaire',
            'role.editor' => 'éditeur',
            'role.reader' => 'lecteur',
            'untitled' => 'Sans titre',
        ],
        'it' => [
            'invitation.subject' => '{name} ti invita su Sodeli',
            'invitation.body' => "Ciao\n\n{name} ti invita su Sodeli, per pagine, note e database, su {server}.\n\nCrea il tuo account con questo link entro {days} giorni. Funziona una volta sola:\n{url}\n",
            'shared.subject' => '{name} ha condiviso «{space}» con te',
            'shared.body' => "Ciao {recipient}\n\n{name} ha condiviso lo spazio «{space}» con te in Sodeli, come {role}. Appare nella barra laterale con la tua prossima sincronizzazione:\n{url}\n",
            'reminder.subject' => 'Promemoria: {task}',
            'reminder.body' => "{task}\n\nIn «{page}»:\n{url}\n\nRicevi i promemoria per e-mail come dicono le impostazioni di Sodeli (Promemoria).\n",
            'role.owner' => 'proprietario',
            'role.editor' => 'editor',
            'role.reader' => 'lettore',
            'untitled' => 'Senza titolo',
        ],
    ];

    /** An invitation's link, from whoever made it, valid for `$days`. */
    public static function invitation(string $language, string $to, string $inviter, string $server, string $url, int $days): Message
    {
        $values = ['name' => $inviter, 'server' => $server, 'url' => $url, 'days' => (string) $days];

        return new Message($to, '', self::text($language, 'invitation.subject', $values), self::text($language, 'invitation.body', $values));
    }

    /** A space shared with the recipient by another member, as a role ("owner", "editor", "reader"). */
    public static function shared(string $language, string $to, string $recipient, string $sharer, string $space, string $role, string $url): Message
    {
        $values = [
            'name' => $sharer,
            'recipient' => $recipient,
            'space' => trim($space) === '' ? self::text($language, 'untitled', []) : $space,
            'role' => self::text($language, "role.{$role}", []),
            'url' => $url,
        ];

        return new Message($to, $recipient, self::text($language, 'shared.subject', $values), self::text($language, 'shared.body', $values));
    }

    /** A task's reminder: its text, and the page it's in, by its title ("" for untitled), with a link to it. */
    public static function reminder(string $language, string $to, string $recipient, string $task, string $page, string $url): Message
    {
        $title = trim($page) === '' ? self::text($language, 'untitled', []) : $page;
        $values = ['task' => trim($task) === '' ? $title : $task, 'page' => $title, 'url' => $url];

        return new Message($to, $recipient, self::text($language, 'reminder.subject', $values), self::text($language, 'reminder.body', $values));
    }

    /** @return array<string, array<string, string>> every text, by language, for the tests */
    public static function texts(): array
    {
        return self::TEXTS;
    }

    /** @param array<string, string> $values */
    private static function text(string $language, string $id, array $values): string
    {
        $text = self::TEXTS[Language::of($language)][$id];
        // A subject is one line, whatever a name holds.
        $values = array_map(static fn(string $value): string => str_contains($id, 'subject') ? preg_replace('/\s+/u', ' ', $value) ?? $value : $value, $values);

        return strtr($text, array_combine(array_map(static fn(string $key): string => "{{$key}}", array_keys($values)), $values));
    }
}
