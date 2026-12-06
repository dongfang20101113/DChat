# IP HTTPS production entry

The mainland-hosted `dchat.xin` currently returns an external 403 because the domain
does not have an ICP filing. The interim secure entry is
`https://120.26.223.225/`. The gateway continues listening on port 8080 for existing
clients; nginx proxies HTTPS and WebSocket traffic to it.

The IP certificate is a Let's Encrypt short-lived certificate (about six days).
Certbot 5.4 or newer is required for IP webroot issuance. The snap Certbot timer
renews it, and `certbot-renew-nginx.sh` reloads nginx after a successful renewal.
Keep port 80 reachable for ACME HTTP-01 validation.

The production nginx site is `tools/nginx-dchat-ip.conf`. Certificate paths are
`/etc/letsencrypt/live/120.26.223.225/{fullchain,privkey}.pem`. Check renewal with
`sudo /snap/bin/certbot renew --dry-run`, then check `nginx` and `dchat-webd`.

For requests to `http://dchat.xin` that reach this nginx instance, a temporary
302 redirect leads to the HTTPS IP entry. It uses `Cache-Control: no-store` so
browsers do not retain the redirect after the domain is filed. This is not a
domain-hosted HTTPS entry: public requests can still be intercepted before
reaching nginx, and users should not submit credentials on the HTTP domain.

When the domain is filed and reachable, issue a domain certificate and switch the
nginx `server_name` and certificate paths in a separate reviewed change.
