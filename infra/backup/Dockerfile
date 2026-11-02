FROM postgres:16-alpine
RUN mkdir -p /backups && chown postgres:postgres /backups
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod 0755 /usr/local/bin/backup.sh
USER postgres
ENTRYPOINT ["/usr/local/bin/backup.sh"]
