#!/usr/bin/env bash
#
# Uploads a release directory (the server, with vendor/ and ui/index.html) to an FTP-only webspace with lftp, then
# runs the database migrations through POST /api/deploy/migrate, authorized by a one-time token
# (server/src/Deploy/DeployToken.php).
#
# The deploy job in .github/workflows/ci.yml runs it. It also runs locally (it needs lftp, curl and openssl):
#
#   LFTP_PASSWORD=… DEPLOY_FTP_HOST=… DEPLOY_FTP_USER=… DEPLOY_FTP_PATH=… DEPLOY_URL=… \
#     bash .github/scripts/deploy-ftp.sh release
#
# Optional: DEPLOY_FTP_PORT (default 21), DEPLOY_FTP_CA_FILE (a CA bundle to verify the server's certificate with).

set -euo pipefail

release=$(cd "${1:?Usage: deploy-ftp.sh <release directory>}" && pwd)
: "${DEPLOY_FTP_HOST:?must be set}" "${DEPLOY_FTP_USER:?must be set}" "${DEPLOY_FTP_PATH:?must be set}"
: "${DEPLOY_URL:?must be set}" "${LFTP_PASSWORD:?must be set (the FTP password)}"

work=$(mktemp -d)
token_uploaded=false

# Runs the lftp commands from stdin in a new session. TLS is mandatory for the login and every transfer, and the
# certificate must be valid for DEPLOY_FTP_HOST: there is no fallback to plain FTP.
ftp() {
	{
		cat <<-EOF
			set cmd:fail-exit yes
			set net:timeout 30
			set net:max-retries 3
			set net:reconnect-interval-base 5
			set ftp:ssl-force yes
			set ftp:ssl-protect-data yes
			set ftp:ssl-protect-list yes
			set ssl:verify-certificate yes
			set ssl:check-hostname yes
			${DEPLOY_FTP_CA_FILE:+set ssl:ca-file "$DEPLOY_FTP_CA_FILE"}
			set ftp:list-options -a
			set xfer:use-temp-file yes
			open --env-password -u "$DEPLOY_FTP_USER" -p "${DEPLOY_FTP_PORT:-21}" "ftp://$DEPLOY_FTP_HOST"
			cd "$DEPLOY_FTP_PATH"
		EOF
		cat
	} >"$work/session.lftp"
	lftp -f "$work/session.lftp"
}

cleanup() {
	if [ "$token_uploaded" = true ]; then
		# The server deletes the token when it checks it. This covers a failed or skipped call.
		echo 'rm -f var/deploy-token' | ftp || echo "::warning::Could not delete var/deploy-token on the server."
	fi
	rm -rf "$work"
}
trap cleanup EXIT

# A fresh token for every deploy: 32 random bytes, base64url. Only its SHA-256 goes to the server.
token=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')
if [ -n "${GITHUB_ACTIONS:-}" ]; then
	echo "::add-mask::$token"
fi
printf '%s' "$token" | openssl dgst -sha256 -r | cut -d' ' -f1 >"$work/deploy-token"
printf 'Authorization: Bearer %s\n' "$token" >"$work/auth-header"

cd "$release"

# vendor/ is most of the upload, but changes only with composer.json and composer.lock, so it's skipped when the
# server has the same contents already. vendor/.deploy-hash on the server holds the fingerprint of the last complete
# upload: it's deleted before vendor/ goes up and written after, so an interrupted upload is redone next time.
vendor_hash=$(find vendor -type f -print0 | LC_ALL=C sort -z | xargs -0 openssl dgst -sha256 -r | openssl dgst -sha256 -r | cut -d' ' -f1)
printf '%s\n' "$vendor_hash" >"$work/vendor-hash"
if echo "get vendor/.deploy-hash -o \"$work/vendor-hash.remote\"" | ftp 2>/dev/null &&
	[ "$(cat "$work/vendor-hash.remote")" = "$vendor_hash" ]; then
	echo "vendor/ is unchanged on the server, skipping it"
	vendor_exclude="--exclude '^vendor/'" vendor_before='' vendor_after=''
else
	vendor_exclude='' vendor_before='rm -f vendor/.deploy-hash' vendor_after="put \"$work/vendor-hash\" -o vendor/.deploy-hash"
fi

echo "Uploading $release to $DEPLOY_FTP_HOST:$DEPLOY_FTP_PATH"
# Every file goes up under a temporary name and is renamed once complete, so no request sees half a file. --delete
# spares what isn't the release's: config.php, the contents of var/, the host's .user.ini files, its .well-known/ in
# public/, and every folder in the root whose name starts with a dot (the release has none, so they are the host's,
# such as CloudLinux's .cagefs/ and .cl.selector/), and a skipped vendor/. ui/index.html and public/index.php go up
# last, the app before the code that serves it, so a request meets the new code only once everything is there.
ftp <<EOF
$vendor_before
mirror --reverse --delete --parallel=3 --verbose $vendor_exclude --exclude '^config\.php\$' --exclude '^var/.' --exclude '^\.[^/]+/' --exclude '^\.user\.ini\$' --exclude '^public/\.well-known/' --exclude '^public/\.user\.ini\$' --exclude '^ui/index\.html\$' --exclude '^public/index\.php\$' . .
$vendor_after
put ui/index.html -o ui/index.html
put public/index.php -o public/index.php
put "$work/deploy-token" -o var/deploy-token
EOF
token_uploaded=true

echo "Running the database migrations"
# Only the status of a failure is printed, never its body: the log may be public, and with debug on, the server's
# answer would carry the exception's details. The server logs a 5xx itself.
if ! status=$(curl --silent --show-error --output "$work/migrate-result" --write-out '%{http_code}' --request POST \
	--header "@$work/auth-header" "${DEPLOY_URL%/}/api/deploy/migrate"); then
	echo "::error::The migrations could not be run: the server didn't answer."
	exit 1
fi
if [ "$status" != 200 ]; then
	echo "::error::The migrations failed with HTTP $status. The server's error log has the details."
	exit 1
fi
# A 200 that isn't Sodeli's answer came from the host (a page of its own, or a cache), so nothing ran.
if ! grep -q '^{"applied":\[' "$work/migrate-result"; then
	echo "::error::The migrations' answer isn't Sodeli's: the host answered instead, and nothing ran."
	exit 1
fi
echo "Migrations: $(cat "$work/migrate-result")"
