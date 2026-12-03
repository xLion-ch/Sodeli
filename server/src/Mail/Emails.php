<?php

declare(strict_types=1);

namespace Sodeli\Mail;

/**
 * The server's emails, in the app's four languages: an invitation's link, a space shared with someone, a task's
 * reminder, and a newer release, to the admins. Plain text, with the values they name in braces.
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
            'sealedReminder.subject' => 'Reminder: a task is due',
            'sealedReminder.body' => "A task is due. Its page is encrypted, so this email can't say which:\n{url}\n\nYou get reminders by email as Sodeli's settings say (Reminders).\n",
            'update.subject' => 'Sodeli {version} is out',
            'update.body' => "Hello {recipient}\n\nSodeli {version} is out; {server} runs {running}. What's new:\n{notes}\n\nInstall it in the settings (Server):\n{url}\n\nYou get this email as an administrator, once per version.\n",
            'reset.subject' => 'Your code for a new Sodeli password',
            'reset.body' => "Hello {recipient}\n\nSomeone, hopefully you, asked for a new password for your Sodeli account. Type this code where you asked, within {minutes} minutes:\n\n{code}\n\nIf it wasn't you, ignore this email: your password stays as it is.\n",
            'wrongCode.subject' => 'Someone has your Sodeli password',
            'wrongCode.body' => "Hello {recipient}\n\nSomeone logged in to your Sodeli account with your password just now, then typed a wrong code for its second step. If that was you, ignore this email.\n\nIf it wasn't, they know your password. Change it in Sodeli's settings (Password), which also logs out your other devices.\n\nYou get this email at most once an hour.\n",
            'join.subject' => 'Your code to join Sodeli',
            'join.body' => "Hello\n\nSomeone, hopefully you, is making a Sodeli account with this address. Type this code where you asked, within {minutes} minutes:\n\n{code}\n\nIf it wasn't you, ignore this email: no account is made with it.\n",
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
            'sealedReminder.subject' => 'Erinnerung: eine Aufgabe ist fällig',
            'sealedReminder.body' => "Eine Aufgabe ist fällig. Ihre Seite ist verschlüsselt, darum kann diese E-Mail nicht sagen, welche:\n{url}\n\nDu erhältst Erinnerungen per E-Mail, wie es in Sodelis Einstellungen steht (Erinnerungen).\n",
            'update.subject' => 'Sodeli {version} ist da',
            'update.body' => "Hallo {recipient}\n\nSodeli {version} ist da; auf {server} läuft {running}. Was neu ist:\n{notes}\n\nInstalliere es in den Einstellungen (Server):\n{url}\n\nDu erhältst diese E-Mail als Administrator, einmal pro Version.\n",
            'reset.subject' => 'Dein Code für ein neues Sodeli-Passwort',
            'reset.body' => "Hallo {recipient}\n\nJemand, hoffentlich du, hat ein neues Passwort für dein Sodeli-Konto verlangt. Gib diesen Code innert {minutes} Minuten dort ein, wo du es verlangt hast:\n\n{code}\n\nWarst du es nicht, ignoriere diese E-Mail: Dein Passwort bleibt, wie es ist.\n",
            'wrongCode.subject' => 'Jemand kennt dein Sodeli-Passwort',
            'wrongCode.body' => "Hallo {recipient}\n\nJemand hat sich soeben mit deinem Passwort bei deinem Sodeli-Konto angemeldet und dann einen falschen Code für den zweiten Schritt eingegeben. Warst du es, ignoriere diese E-Mail.\n\nWarst du es nicht, kennt diese Person dein Passwort. Ändere es in Sodelis Einstellungen (Passwort), was auch deine anderen Geräte abmeldet.\n\nDu erhältst diese E-Mail höchstens einmal pro Stunde.\n",
            'join.subject' => 'Dein Code für Sodeli',
            'join.body' => "Hallo\n\nJemand, hoffentlich du, erstellt mit dieser Adresse ein Sodeli-Konto. Gib diesen Code innert {minutes} Minuten dort ein, wo du ihn verlangt hast:\n\n{code}\n\nWarst du es nicht, ignoriere diese E-Mail: Ohne ihn entsteht kein Konto.\n",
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
            'sealedReminder.subject' => 'Rappel : une tâche arrive à échéance',
            'sealedReminder.body' => "Une tâche arrive à échéance. Sa page est chiffrée, cet e-mail ne peut donc pas dire laquelle :\n{url}\n\nVous recevez des rappels par e-mail selon les réglages de Sodeli (Rappels).\n",
            'update.subject' => 'Sodeli {version} est disponible',
            'update.body' => "Bonjour {recipient}\n\nSodeli {version} est disponible ; {server} utilise {running}. Les nouveautés :\n{notes}\n\nInstallez-le dans les réglages (Serveur) :\n{url}\n\nVous recevez cet e-mail en tant qu'administrateur, une fois par version.\n",
            'reset.subject' => 'Votre code pour un nouveau mot de passe Sodeli',
            'reset.body' => "Bonjour {recipient}\n\nQuelqu'un, vous espérons-le, a demandé un nouveau mot de passe pour votre compte Sodeli. Saisissez ce code là où vous l'avez demandé, d'ici {minutes} minutes :\n\n{code}\n\nSi ce n'était pas vous, ignorez cet e-mail : votre mot de passe reste tel quel.\n",
            'wrongCode.subject' => "Quelqu'un connaît votre mot de passe Sodeli",
            'wrongCode.body' => "Bonjour {recipient}\n\nQuelqu'un vient de se connecter à votre compte Sodeli avec votre mot de passe, puis a saisi un code erroné pour la deuxième étape. Si c'était vous, ignorez cet e-mail.\n\nSinon, cette personne connaît votre mot de passe. Changez-le dans les réglages de Sodeli (Mot de passe), ce qui déconnecte aussi vos autres appareils.\n\nVous recevez cet e-mail au plus une fois par heure.\n",
            'join.subject' => 'Votre code pour rejoindre Sodeli',
            'join.body' => "Bonjour\n\nQuelqu'un, vous espérons-le, crée un compte Sodeli avec cette adresse. Saisissez ce code là où vous l'avez demandé, d'ici {minutes} minutes :\n\n{code}\n\nSi ce n'était pas vous, ignorez cet e-mail : aucun compte n'est créé sans lui.\n",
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
            'sealedReminder.subject' => "Promemoria: un'attività è in scadenza",
            'sealedReminder.body' => "Un'attività è in scadenza. La sua pagina è cifrata, perciò questa e-mail non può dire quale:\n{url}\n\nRicevi i promemoria per e-mail come dicono le impostazioni di Sodeli (Promemoria).\n",
            'update.subject' => 'Sodeli {version} è disponibile',
            'update.body' => "Ciao {recipient}\n\nSodeli {version} è disponibile; {server} usa {running}. Le novità:\n{notes}\n\nInstallalo nelle impostazioni (Server):\n{url}\n\nRicevi questa e-mail come amministratore, una volta per versione.\n",
            'reset.subject' => 'Il tuo codice per una nuova password di Sodeli',
            'reset.body' => "Ciao {recipient}\n\nQualcuno, speriamo tu, ha chiesto una nuova password per il tuo account Sodeli. Inserisci questo codice dove l'hai chiesta, entro {minutes} minuti:\n\n{code}\n\nSe non sei stato tu, ignora questa e-mail: la tua password resta com'è.\n",
            'wrongCode.subject' => 'Qualcuno conosce la tua password di Sodeli',
            'wrongCode.body' => "Ciao {recipient}\n\nQualcuno ha appena effettuato l'accesso al tuo account Sodeli con la tua password, poi ha inserito un codice errato per il secondo passaggio. Se sei stato tu, ignora questa e-mail.\n\nAltrimenti, questa persona conosce la tua password. Cambiala nelle impostazioni di Sodeli (Password), che disconnette anche gli altri tuoi dispositivi.\n\nRicevi questa e-mail al massimo una volta all'ora.\n",
            'join.subject' => 'Il tuo codice per unirti a Sodeli',
            'join.body' => "Ciao\n\nQualcuno, speriamo tu, sta creando un account Sodeli con questo indirizzo. Inserisci questo codice dove l'hai chiesto, entro {minutes} minuti:\n\n{code}\n\nSe non sei stato tu, ignora questa e-mail: senza di esso nessun account viene creato.\n",
            'role.owner' => 'proprietario',
            'role.editor' => 'editor',
            'role.reader' => 'lettore',
            'untitled' => 'Senza titolo',
        ],
    ];

    /**
     * To an account whose password was right just now, followed by a wrong code for its second step: someone may
     * have the password.
     */
    public static function wrongCode(string $language, string $to, string $recipient): Message
    {
        $values = ['recipient' => $recipient];

        return new Message($to, $recipient, self::text($language, 'wrongCode.subject', $values), self::text($language, 'wrongCode.body', $values));
    }

    /** A code that confirms the address an invitation's account is made with, valid for `$minutes`. */
    public static function joinCode(string $language, string $to, string $code, int $minutes): Message
    {
        $values = ['code' => $code, 'minutes' => (string) $minutes];

        return new Message($to, '', self::text($language, 'join.subject', $values), self::text($language, 'join.body', $values));
    }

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

    /** A reminder of a task in an encrypted space, which the server can't read: only that one is due, and the link. */
    public static function sealedReminder(string $language, string $to, string $recipient, string $url): Message
    {
        $values = ['url' => $url];

        return new Message($to, $recipient, self::text($language, 'sealedReminder.subject', $values), self::text($language, 'sealedReminder.body', $values));
    }

    /** A newer release, to an admin: which, what the server runs, its release notes, and a link to the settings. */
    public static function updateAvailable(string $language, string $to, string $recipient, string $version, string $running, string $server, string $notes, string $url): Message
    {
        $values = ['recipient' => $recipient, 'version' => $version, 'running' => $running, 'server' => $server, 'notes' => $notes, 'url' => $url];

        return new Message($to, $recipient, self::text($language, 'update.subject', $values), self::text($language, 'update.body', $values));
    }

    /**
     * A code for a new password, which its owner types where they asked, within `$minutes`. No link: it would name the
     * server by the request's Host, which whoever asks chooses.
     */
    public static function passwordReset(string $language, string $to, string $recipient, string $code, int $minutes): Message
    {
        $values = ['recipient' => $recipient, 'code' => $code, 'minutes' => (string) $minutes];

        return new Message($to, $recipient, self::text($language, 'reset.subject', $values), self::text($language, 'reset.body', $values));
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
