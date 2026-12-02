<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;
use Sodeli\Mail\MailTransport;
use Sodeli\Mail\Message;

/**
 * POST /api/setup/mail {code, mail, to}: sends a test email as the installer would have the server send them:
 * {ok: true}, or {ok: false, detail}, what the SMTP server said.
 */
final readonly class InstallMailAction
{
    public function __construct(
        private InstallGate $gate,
        private MailTransport $transport,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $this->gate->require($request, $input);
        $mail = InstallInput::mail($request, $input) ?? throw new \Sodeli\Http\ClientError($request, 422, 'invalid', 'mail');
        $to = $input->email('to');
        $host = $request->getUri()->getHost();
        try {
            $this->transport->send($mail, new Message($to, '', "Sodeli: test email from {$host}", "This email tests the settings that Sodeli's installer on {$host} sends emails with. They work.\n"));
        } catch (\RuntimeException $exception) {
            return Json::respond($response, ['ok' => false, 'detail' => $exception->getMessage()]);
        }

        return Json::respond($response, ['ok' => true]);
    }
}
