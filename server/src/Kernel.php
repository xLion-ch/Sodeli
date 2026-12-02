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
use Sodeli\Http\Action\CalDavCalendarAction;
use Sodeli\Http\Action\CalDavCollectionAction;
use Sodeli\Http\Action\CalDavEventAction;
use Sodeli\Http\Action\CalDavWellKnownAction;
use Sodeli\Http\Action\CalendarPasswordsAction;
use Sodeli\Http\Action\ChangesAction;
use Sodeli\Http\Action\ConfigAction;
use Sodeli\Http\Action\CreateInvitationAction;
use Sodeli\Http\Action\DeleteDeviceAction;
use Sodeli\Http\Action\DeleteInvitationAction;
use Sodeli\Http\Action\DeployMigrateAction;
use Sodeli\Http\Action\DevicesAction;
use Sodeli\Http\Action\FileAction;
use Sodeli\Http\Action\FileTrashAction;
use Sodeli\Http\Action\HandoffAction;
use Sodeli\Http\Action\HealthAction;
use Sodeli\Http\Action\InvitationsAction;
use Sodeli\Http\Action\JoinAction;
use Sodeli\Http\Action\JoinStatusAction;
use Sodeli\Http\Action\LoginAction;
use Sodeli\Http\Action\LoginCodeAction;
use Sodeli\Http\Action\LogoutAction;
use Sodeli\Http\Action\MeAction;
use Sodeli\Http\Action\PasskeyLoginAction;
use Sodeli\Http\Action\PasskeysAction;
use Sodeli\Http\Action\PushSubscriptionAction;
use Sodeli\Http\Action\RecordsAction;
use Sodeli\Http\Action\RemindersAction;
use Sodeli\Http\Action\RestoreAction;
use Sodeli\Http\Action\ServiceWorkerAction;
use Sodeli\Http\Action\SetupAction;
use Sodeli\Http\Action\SetupStatusAction;
use Sodeli\Http\Action\SharedAction;
use Sodeli\Http\Action\SharedChangesAction;
use Sodeli\Http\Action\ShareLinksAction;
use Sodeli\Http\Action\SpaceMembersAction;
use Sodeli\Http\Action\SpacesAction;
use Sodeli\Http\Action\TwoFactorAction;
use Sodeli\Http\Action\UiAction;
use Sodeli\Http\Action\UsersAction;
use Sodeli\Http\Action\VersionAction;
use Sodeli\Http\Action\VersionsAction;
use Sodeli\Http\ErrorHandler;
use Sodeli\Http\JsonErrorRenderer;
use Sodeli\Http\Middleware\AdminMiddleware;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Http\Middleware\CalDavMiddleware;
use Sodeli\Http\Middleware\CalDavRecorderMiddleware;
use Sodeli\Http\Middleware\SecurityHeadersMiddleware;
use Sodeli\Mail\MailTransport;
use Sodeli\Mail\PhpMailerTransport;
use Sodeli\Push\HttpPushTransport;
use Sodeli\Push\PushTransport;
use Sodeli\Push\VapidKeys;

/**
 * Builds the Slim app: the API under /api, and the bundled app for every other GET.
 */
final class Kernel
{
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
                PushTransport::class => \DI\get(HttpPushTransport::class),
                MailTransport::class => \DI\get(PhpMailerTransport::class),
                ResponseFactoryInterface::class => \DI\get(\Slim\Psr7\Factory\ResponseFactory::class),
            ])
            ->addDefinitions($definitions)
            ->build();

        $app = AppFactory::createFromContainer($container);

        $app->addBodyParsingMiddleware();
        $app->addRoutingMiddleware();
        $app->add(SecurityHeadersMiddleware::class);
        $errorHandler = new ErrorHandler($app->getCallableResolver(), $app->getResponseFactory());
        // The app's own pages never fail (UiAction answers every path), so every error is the API's, in JSON.
        $errorHandler->forceContentType('application/json');
        $errorHandler->registerErrorRenderer('application/json', JsonErrorRenderer::class);
        $app->addErrorMiddleware($config->debug, true, $config->debug)->setDefaultErrorHandler($errorHandler);

        // Slim binds a group's closure to the container, so it must not be static.
        $app->group('/api', function (RouteCollectorProxy $api): void {
            $api->get('/health', HealthAction::class);
            $api->post('/deploy/migrate', DeployMigrateAction::class);
            $api->get('/setup', SetupStatusAction::class);
            $api->post('/setup', SetupAction::class);
            $api->post('/setup/restore[/{step:rows|finish}]', RestoreAction::class);
            $api->put('/setup/restore/files/{space}/{file}', RestoreAction::class);
            $api->post('/auth/login', LoginAction::class);
            $api->post('/auth/login/code', LoginCodeAction::class);
            $api->post('/auth/passkey[/{step:options}]', PasskeyLoginAction::class);
            $api->post('/auth/handoff', HandoffAction::class);
            $api->get('/join/{token}', JoinStatusAction::class);
            $api->post('/join/{token}', JoinAction::class);
            $api->get('/shared/{token}[/files/{file}]', SharedAction::class);
            $api->get('/shared/{token}/{what:records|changes}', SharedChangesAction::class);
            $api->post('/shared/{token}/{what:changes}', SharedChangesAction::class);
            $api->map(['GET', 'POST'], '/reminders/run', RemindersAction::class);

            // Everything from here on needs a logged-in device.
            $api->group('', function (RouteCollectorProxy $authenticated): void {
                $authenticated->get('/auth/me', MeAction::class);
                $authenticated->get('/config', ConfigAction::class);
                $authenticated->post('/auth/logout', LogoutAction::class);
                $authenticated->get('/auth/two-factor', TwoFactorAction::class);
                $authenticated->post('/auth/two-factor/{step:setup|enable|disable|recovery-codes}', TwoFactorAction::class);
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
                $authenticated->map(['GET', 'PUT', 'DELETE'], '/spaces/{space}/files/{file}', FileAction::class);
                $authenticated->map(['GET', 'POST'], '/spaces/{space}/links', ShareLinksAction::class);
                $authenticated->delete('/spaces/{space}/links/{id:[0-9]+}', ShareLinksAction::class);
                $authenticated->get('/files/trash', FileTrashAction::class);
                $authenticated->map(['PUT', 'DELETE'], '/push/subscription', PushSubscriptionAction::class);

                // The admin's alone.
                $authenticated->group('', function (RouteCollectorProxy $admin): void {
                    $admin->get('/invitations', InvitationsAction::class);
                    $admin->post('/invitations', CreateInvitationAction::class);
                    $admin->delete('/invitations/{id:[0-9]+}', DeleteInvitationAction::class);
                    $admin->get('/admin/backup', BackupAction::class);
                    $admin->get('/admin/backup/tables/{table}', BackupAction::class);
                    $admin->get('/admin/backup/files/{space}/{file}', BackupAction::class);
                })->add(AdminMiddleware::class);
            })->add(AuthenticateMiddleware::class);
        });

        // CalDAV, for calendar apps: the account's calendars, by Basic Auth with a calendar password.
        $app->map(['GET', 'PROPFIND', 'OPTIONS'], '/.well-known/caldav', CalDavWellKnownAction::class)->add(CalDavRecorderMiddleware::class);
        $app->map(['PROPFIND'], '/', CalDavWellKnownAction::class)->add(CalDavRecorderMiddleware::class);
        $app->group('/caldav', function (RouteCollectorProxy $dav): void {
            $dav->map(['OPTIONS', 'PROPFIND'], '[/[{collection:principal|calendars}[/]]]', CalDavCollectionAction::class);
            $dav->map(['OPTIONS', 'PROPFIND', 'PROPPATCH', 'REPORT'], '/calendars/{calendar}[/]', CalDavCalendarAction::class);
            $dav->map(['OPTIONS', 'GET', 'HEAD', 'PROPFIND', 'PUT', 'DELETE', 'MOVE'], '/calendars/{calendar}/{event}', CalDavEventAction::class);
        })->add(CalDavMiddleware::class)->add(CalDavRecorderMiddleware::class);

        $app->get('/sw.js', ServiceWorkerAction::class);
        $app->get('/manifest.webmanifest', AppFileAction::class);
        $app->get('/app-icons/{icon}', AppFileAction::class);
        $app->get('/{path:.*}', UiAction::class);

        return $app;
    }
}
