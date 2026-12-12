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
The IP HTTPS host is the nginx default for port 443 because clients connecting
to an IP address can omit SNI. Keep `default_server` on that host when adding
name-based HTTPS hosts, or the IP address will receive a domain certificate.

For requests to `http://dchat.xin` that reach this nginx instance, a temporary
302 redirect leads to the HTTPS IP entry. It uses `Cache-Control: no-store` so
browsers do not retain the redirect after the domain is filed. This is not a
domain-hosted HTTPS entry: public requests can still be intercepted before
reaching nginx, and users should not submit credentials on the HTTP domain.

Browsers may upgrade `dchat.xin` to HTTPS before requesting the HTTP redirect.
The HTTPS host in `tools/nginx-dchat-ip.conf` may be deployed only after a
certificate valid for `dchat.xin` exists at the listed Let's Encrypt path.
Until then, nginx serves the IP certificate to that name and browsers correctly
reject it. A domain certificate permits a safe 302 redirect to the IP entry
when the request reaches nginx; it does not remove the upstream ICP block.
DNS-01 validation is required while the public HTTP challenge path is blocked.
If DNS-01 is completed manually, renewal also needs a new DNS validation before
certificate expiry unless DNS updates are automated.
The first `dchat.xin` certificate was issued by manual DNS-01 validation on
2026-12-06 and expires on 2027-03-06. Its renewal is not automatic; repeat the
DNS validation before expiry. The temporary TXT value used for this issuance
may be removed, while the domain's A record must stay in place.

When the domain is filed and reachable, issue a domain certificate and switch the
nginx `server_name` and certificate paths in a separate reviewed change.
