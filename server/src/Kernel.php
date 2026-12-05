<?php

declare(strict_types=1);

namespace Sodeli;

use DI\Container;
use DI\ContainerBuilder;
use Psr\Http\Message\ResponseFactoryInterface;
use Slim\App;
use Slim\Factory\AppFactory;
use Slim\Routing\RouteCollectorProxy;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\Http\Action\AppFileAction;
use Sodeli\Http\Action\BackupAction;
use Sodeli\Http\Action\BackupDavAction;
use Sodeli\Http\Action\CalDavCalendarAction;
use Sodeli\Http\Action\CalDavCollectionAction;
use Sodeli\Http\Action\CalDavEventAction;
use Sodeli\Http\Action\CalDavWellKnownAction;
use Sodeli\Http\Action\CalendarPasswordsAction;
use Sodeli\Http\Action\ChangesAction;
use Sodeli\Http\Action\ConfigAction;
use Sodeli\Http\Action\ConfirmAction;
use Sodeli\Http\Action\CreateInvitationAction;
use Sodeli\Http\Action\CronAction;
use Sodeli\Http\Action\DeleteDeviceAction;
use Sodeli\Http\Action\DeleteInvitationAction;
use Sodeli\Http\Action\DevicesAction;
use Sodeli\Http\Action\EncryptionAction;
use Sodeli\Http\Action\FileAction;
use Sodeli\Http\Action\FilesAction;
use Sodeli\Http\Action\FileTrashAction;
use Sodeli\Http\Action\HandoffAction;
use Sodeli\Http\Action\HealthAction;
use Sodeli\Http\Action\Install\InstallCheckAction;
use Sodeli\Http\Action\Install\InstallCodeAction;
use Sodeli\Http\Action\Install\InstallConfigAction;
use Sodeli\Http\Action\Install\InstallDatabaseAction;
use Sodeli\Http\Action\Install\InstallMailAction;
use Sodeli\Http\Action\Install\InstallStatusAction;
use Sodeli\Http\Action\InvitationsAction;
use Sodeli\Http\Action\JoinAction;
use Sodeli\Http\Action\JoinCodeAction;
use Sodeli\Http\Action\JoinStatusAction;
use Sodeli\Http\Action\LinkedPagesAction;
use Sodeli\Http\Action\LoginAction;
use Sodeli\Http\Action\LoginCodeAction;
use Sodeli\Http\Action\LogoutAction;
use Sodeli\Http\Action\MeAction;
use Sodeli\Http\Action\PasskeyLoginAction;
use Sodeli\Http\Action\PasskeysAction;
use Sodeli\Http\Action\PasswordAction;
use Sodeli\Http\Action\PushSubscriptionAction;
use Sodeli\Http\Action\RecordsAction;
use Sodeli\Http\Action\RemoveUserAction;
use Sodeli\Http\Action\ResetAction;
use Sodeli\Http\Action\ResetCodeAction;
use Sodeli\Http\Action\ResetLinkAction;
use Sodeli\Http\Action\ResetRequestAction;
use Sodeli\Http\Action\RestoreAction;
use Sodeli\Http\Action\ServerAction;
use Sodeli\Http\Action\ServiceWorkerAction;
use Sodeli\Http\Action\SetupAction;
use Sodeli\Http\Action\SetupStatusAction;
use Sodeli\Http\Action\SharedAction;
use Sodeli\Http\Action\SharedChangesAction;
use Sodeli\Http\Action\SharedUnlockAction;
use Sodeli\Http\Action\ShareLinksAction;
use Sodeli\Http\Action\SpaceEncryptionAction;
use Sodeli\Http\Action\SpaceMembersAction;
use Sodeli\Http\Action\SpacesAction;
use Sodeli\Http\Action\TwoFactorAction;
use Sodeli\Http\Action\UiAction;
use Sodeli\Http\Action\UpdateAction;
use Sodeli\Http\Action\UsersAction;
use Sodeli\Http\Action\VersionAction;
use Sodeli\Http\Action\VersionsAction;
use Sodeli\Http\ErrorHandler;
use Sodeli\Http\JsonErrorRenderer;
use Sodeli\Http\Middleware\AdminMiddleware;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Http\Middleware\BackupDavMiddleware;
use Sodeli\Http\Middleware\CalDavMiddleware;
use Sodeli\Http\Middleware\CalDavRecorderMiddleware;
use Sodeli\Http\Middleware\MaintenanceMiddleware;
use Sodeli\Http\Middleware\SecurityHeadersMiddleware;
use Sodeli\Mail\MailTransport;
use Sodeli\Mail\PhpMailerTransport;
use Sodeli\Push\HttpPushTransport;
use Sodeli\Push\PushTransport;
use Sodeli\Push\VapidKeys;
use Sodeli\Update\ReleaseFeed;

/**
 * Builds the Slim app: the API under /api, and the bundled app for every other GET. Without config.php, the installer
 * instead (createInstaller).
 */
final class Kernel
{
    /** An entry of the installer's container alone (createInstaller). */
    public const string INSTALL_MODE = 'sodeli.install-mode';

    /**
     * @param array<string, mixed> $definitions container entries that replace the defaults, for the tests
     *
     * @return App<Container>
     */
    public static function create(Config $config, Paths $paths, array $definitions = []): App
    {
        $container = (new ContainerBuilder())
            ->useAutowiring(true)
            ->addDefinitions([
                Config::class => $config,
                Paths::class => $paths,
                VersionsConfig::class => $config->versions,
                FilesConfig::class => $config->files,
                \PDO::class => static fn(): \PDO => ConnectionFactory::create($config->db),
                // PHP-DI passes a factory's parameters by their types.
                Migrator::class => static fn(\PDO $pdo): Migrator => new Migrator($pdo, $paths->migrations()),
                VapidKeys::class => static fn(): VapidKeys => VapidKeys::load($paths),
                ReleaseFeed::class => static fn(): ReleaseFeed => ReleaseFeed::of($config),
                PushTransport::class => \DI\get(HttpPushTransport::class),
                MailTransport::class => \DI\get(PhpMailerTransport::class),
                ResponseFactoryInterface::class => \DI\get(\Slim\Psr7\Factory\ResponseFactory::class),
            ])
            ->addDefinitions($definitions)
            ->build();

        $app = self::app($container, $config->debug);

        // Slim binds a group's closure to the container, so it must not be static.
        $app->group('/api', function (RouteCollectorProxy $api): void {
            $api->get('/health', HealthAction::class);
            $api->get('/setup', SetupStatusAction::class);
            $api->post('/setup', SetupAction::class);
            $api->post('/setup/code', InstallCodeAction::class);
            $api->post('/setup/restore[/{step:rows|finish}]', RestoreAction::class);
            $api->put('/setup/restore/files/{space}/{file}', RestoreAction::class);
            $api->post('/auth/login', LoginAction::class);
            $api->post('/auth/login/code', LoginCodeAction::class);
            $api->post('/auth/passkey[/{step:options}]', PasskeyLoginAction::class);
            $api->post('/auth/handoff', HandoffAction::class);
            $api->post('/auth/reset', ResetRequestAction::class);
            $api->post('/auth/reset/code', ResetCodeAction::class);
            $api->map(['GET', 'POST'], '/reset/{token}', ResetAction::class);
            $api->get('/join/{token}', JoinStatusAction::class);
            $api->post('/join/{token}', JoinAction::class);
            $api->post('/join/{token}/code', JoinCodeAction::class);
            $api->get('/shared/{token}[/files/{file}]', SharedAction::class);
            $api->get('/shared/{token}/{what:records|changes}', SharedChangesAction::class);
            $api->post('/shared/{token}/{what:changes}', SharedChangesAction::class);
            $api->post('/shared/{token}/unlock', SharedUnlockAction::class);
            // /api/reminders/run is the cron's name from before it updated the server too.
            $api->map(['GET', 'POST'], '/{cron:cron|reminders/run}', CronAction::class);

            // Everything from here on needs a logged-in device.
            $api->group('', function (RouteCollectorProxy $authenticated): void {
                $authenticated->get('/auth/me', MeAction::class);
                $authenticated->get('/config', ConfigAction::class);
                $authenticated->post('/auth/logout', LogoutAction::class);
                $authenticated->post('/auth/password', PasswordAction::class);
                $authenticated->get('/auth/two-factor', TwoFactorAction::class);
                $authenticated->post('/auth/two-factor/{step:setup|enable|disable|recovery-codes}', TwoFactorAction::class);
                $authenticated->post('/auth/confirm[/{step:options}]', ConfirmAction::class);
                $authenticated->get('/encryption', EncryptionAction::class);
                $authenticated->post('/encryption/{action:start|disable|finish|reset}', EncryptionAction::class);
                $authenticated->get('/passkeys', PasskeysAction::class);
                $authenticated->post('/passkeys[/{step:options}]', PasskeysAction::class);
                $authenticated->delete('/passkeys/{id:[0-9]+}', PasskeysAction::class);
                $authenticated->get('/devices', DevicesAction::class);
                $authenticated->delete('/devices/{id:[0-9]+}', DeleteDeviceAction::class);
                $authenticated->map(['GET', 'POST'], '/calendar-passwords', CalendarPasswordsAction::class);
                $authenticated->delete('/calendar-passwords/{id:[0-9]+}', CalendarPasswordsAction::class);
                $authenticated->get('/users', UsersAction::class);
                $authenticated->get('/spaces', SpacesAction::class);
                $authenticated->map(['GET', 'POST'], '/spaces/{space}/members', SpaceMembersAction::class);
                $authenticated->map(['PUT', 'DELETE'], '/spaces/{space}/members/{member:[0-9]+}', SpaceMembersAction::class);
                $authenticated->map(['GET', 'POST'], '/spaces/{space}/changes', ChangesAction::class);
                $authenticated->get('/spaces/{space}/records', RecordsAction::class);
                $authenticated->map(['GET', 'POST'], '/spaces/{space}/versions', VersionsAction::class);
                $authenticated->get('/spaces/{space}/versions/{version}', VersionAction::class);
                $authenticated->get('/spaces/{space}/files', FilesAction::class);
                $authenticated->map(['GET', 'PUT', 'DELETE'], '/spaces/{space}/files/{file}', FileAction::class);
                $authenticated->put('/spaces/{space}/{what:encryption}', SpaceEncryptionAction::class);
                $authenticated->post('/spaces/{space}/{what:compact}', SpaceEncryptionAction::class);
                $authenticated->map(['GET', 'POST'], '/spaces/{space}/links', ShareLinksAction::class);
                $authenticated->map(['PUT', 'DELETE'], '/spaces/{space}/links/{id:[0-9]+}', ShareLinksAction::class);
                $authenticated->get('/spaces/{space}/linked-pages', LinkedPagesAction::class);
                $authenticated->get('/files/trash', FileTrashAction::class);
                $authenticated->map(['PUT', 'DELETE'], '/push/subscription', PushSubscriptionAction::class);

                // The admin's alone.
                $authenticated->group('', function (RouteCollectorProxy $admin): void {
                    $admin->get('/invitations', InvitationsAction::class);
                    $admin->post('/invitations', CreateInvitationAction::class);
                    $admin->delete('/invitations/{id:[0-9]+}', DeleteInvitationAction::class);
                    $admin->post('/admin/users/{id:[0-9]+}/reset-link', ResetLinkAction::class);
                    $admin->delete('/admin/users/{id:[0-9]+}', RemoveUserAction::class);
                    $admin->get('/admin/backup', BackupAction::class);
                    $admin->get('/admin/backup/tables/{table}', BackupAction::class);
                    $admin->get('/admin/backup/files/{space}/{file}', BackupAction::class);
                    $admin->get('/admin/server', ServerAction::class);
                    $admin->post('/admin/update/{action:check|start|folder|step|rollback}', UpdateAction::class);
                    $admin->put('/admin/update/{action:setting}', UpdateAction::class);
                })->add(AdminMiddleware::class);
            })->add(AuthenticateMiddleware::class);
        })->add(MaintenanceMiddleware::class);

        // CalDAV, for calendar apps: the account's calendars, by Basic Auth with a calendar password.
        $app->map(['GET', 'PROPFIND', 'OPTIONS'], '/.well-known/caldav', CalDavWellKnownAction::class)->add(CalDavRecorderMiddleware::class);
        $app->map(['PROPFIND'], '/', CalDavWellKnownAction::class)->add(CalDavRecorderMiddleware::class);
        $app->group('/caldav', function (RouteCollectorProxy $dav): void {
            $dav->map(['OPTIONS', 'PROPFIND'], '[/[{collection:principal|calendars}[/]]]', CalDavCollectionAction::class);
            $dav->map(['OPTIONS', 'PROPFIND', 'PROPPATCH', 'REPORT'], '/calendars/{calendar}[/]', CalDavCalendarAction::class);
            $dav->map(['OPTIONS', 'GET', 'HEAD', 'PROPFIND', 'PUT', 'DELETE', 'MOVE'], '/calendars/{calendar}/{event}', CalDavEventAction::class);
        })->add(CalDavMiddleware::class)->add(CalDavRecorderMiddleware::class);

        // The nightly backup, read-only, for a sync tool, by Basic Auth with config.php's backup.webdav. Every method,
        // so that those that would write are refused as WebDAV refuses them (405), not by the app's page.
        $app->map(
            ['OPTIONS', 'PROPFIND', 'GET', 'HEAD', 'PUT', 'POST', 'PATCH', 'DELETE', 'PROPPATCH', 'MKCOL', 'COPY', 'MOVE', 'LOCK', 'UNLOCK'],
            '/backup[/{path:.*}]',
            BackupDavAction::class,
        )->add(BackupDavMiddleware::class);

        self::appFiles($app);

        return $app;
    }

    /**
     * The installer, while there's no config.php: /api/health, the app (whose /setup screen runs the installer), and
     * the installer's routes, each but the first needing the install code (Install\InstallCode). No database.
     *
     * @param array<string, mixed> $definitions container entries that replace the defaults, for the tests
     *
     * @return App<Container>
     */
    public static function createInstaller(Paths $paths, array $definitions = []): App
    {
        $container = (new ContainerBuilder())
            ->useAutowiring(true)
            ->addDefinitions([
                self::INSTALL_MODE => true,
                Paths::class => $paths,
                ReleaseFeed::class => static fn(): ReleaseFeed => ReleaseFeed::of(null),
                MailTransport::class => \DI\get(PhpMailerTransport::class),
                ResponseFactoryInterface::class => \DI\get(\Slim\Psr7\Factory\ResponseFactory::class),
            ])
            ->addDefinitions($definitions)
            ->build();

        $app = self::app($container, false);
        $app->group('/api', function (RouteCollectorProxy $api): void {
            $api->get('/health', HealthAction::class);
            $api->get('/setup', InstallStatusAction::class);
            $api->post('/setup/code', InstallCodeAction::class);
            $api->post('/setup/check', InstallCheckAction::class);
            $api->post('/setup/database', InstallDatabaseAction::class);
            $api->post('/setup/mail', InstallMailAction::class);
            $api->post('/setup/config', InstallConfigAction::class);
        });
        self::appFiles($app);

        return $app;
    }

    /**
     * Slim with its middleware: JSON bodies, the security headers, and errors as JSON.
     *
     * @return App<Container>
     */
    private static function app(Container $container, bool $debug): App
    {
        $app = AppFactory::createFromContainer($container);

        $app->addBodyParsingMiddleware();
        $app->addRoutingMiddleware();
        $app->add(SecurityHeadersMiddleware::class);
        $errorHandler = new ErrorHandler($app->getCallableResolver(), $app->getResponseFactory());
        // The app's own pages never fail (UiAction answers every path), so every error is the API's, in JSON.
        $errorHandler->forceContentType('application/json');
        $errorHandler->registerErrorRenderer('application/json', JsonErrorRenderer::class);
        $app->addErrorMiddleware($debug, true, $debug)->setDefaultErrorHandler($errorHandler);

        return $app;
    }

    /**
     * The app's files: its service worker, manifest and icons, and the app itself at every other path.
     *
     * @param App<Container> $app
     */
    private static function appFiles(App $app): void
    {
        $app->get('/sw.js', ServiceWorkerAction::class);
        $app->get('/manifest.webmanifest', AppFileAction::class);
        $app->get('/app-icons/{icon}', AppFileAction::class);
        $app->get('/{path:.*}', UiAction::class);
    }
}
