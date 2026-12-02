<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;
use Sodeli\Install\ConfigWriter;
use Sodeli\Install\DatabaseCheck;
use Sodeli\Install\InstallError;
use Sodeli\Paths;
use Sodeli\Update\UpdateSettings;

/**
 * POST /api/setup/config {code, database, mail, cronToken, updates}: the installer's last step before the admin. It
 * checks the database once more, sets the update setting, and writes config.php (Install\ConfigWriter), then migrates
 * the database: {written: true}. When config.php's folder isn't writable: {written: false, config}, its contents, for
 * the admin to upload by FTP; the server leaves install mode once it's there, and migrates as the admin is made.
 * A database the check refuses: 422 with its error, and "field": "database".
 */
final readonly class InstallConfigAction
{
    public function __construct(
        private InstallGate $gate,
        private ConfigWriter $writer,
        private UpdateSettings $updates,
        private Paths $paths,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $this->gate->require($request, $input);
        $database = InstallInput::database($request, $input);
        $mail = InstallInput::mail($request, $input);
        $cronToken = $input->string('cronToken', 128, 32);
        if (preg_match('/^[A-Za-z0-9_-]+$/', $cronToken) !== 1) {
            throw new ClientError($request, 422, 'invalid', 'cronToken');
        }
        $policy = $input->string('updates', 20);
        if (!in_array($policy, UpdateSettings::POLICIES, true)) {
            throw new ClientError($request, 422, 'invalid', 'updates');
        }
        try {
            DatabaseCheck::check($database);
        } catch (InstallError $error) {
            throw new ClientError($request, 422, $error->error, 'database');
        }

        $this->updates->setPolicy($policy);
        $config = ConfigWriter::render($database, $mail, $cronToken);
        if (!$this->writer->write($config)) {
            return Json::respond($response, ['written' => false, 'config' => $config]);
        }
        (new Migrator(ConnectionFactory::create($database), $this->paths->migrations()))->migrate();

        return Json::respond($response, ['written' => true]);
    }
}
