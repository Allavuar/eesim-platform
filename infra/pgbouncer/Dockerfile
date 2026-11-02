FROM alpine:3.21
RUN apk add --no-cache pgbouncer \
 && adduser -D -H -u 10001 bouncer
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 0755 /usr/local/bin/entrypoint.sh
USER bouncer
EXPOSE 6432
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD nc -z 127.0.0.1 6432 || exit 1
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
