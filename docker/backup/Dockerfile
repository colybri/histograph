# The database image brings pg_dump and pg_restore in the version of the server.
FROM rclone/rclone:1.76.1 AS rclone

FROM postgis/postgis:18-3.7
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/
COPY *.sh /usr/local/bin/
# Without it, "does not exist, skipping" fills the output.
ENV PGOPTIONS="-c client_min_messages=warning"
USER postgres
ENTRYPOINT []
CMD ["backup.sh"]
