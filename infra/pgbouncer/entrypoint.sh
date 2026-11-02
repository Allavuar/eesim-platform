#!/bin/sh
# Конфигурация PgBouncer из переменных окружения. Файлы — во временном каталоге контейнера.
set -eu
: "${DB_HOST:?}" "${DB_PORT:=5432}" "${DB_NAME:?}" "${DB_USER:?}" "${DB_PASSWORD:?}"
: "${PGB_POOL_MODE:=transaction}" "${PGB_MAX_CLIENT_CONN:=2000}" "${PGB_DEFAULT_POOL_SIZE:=50}" "${PGB_MIN_POOL_SIZE:=10}"
umask 077
D=/tmp/pgbouncer
mkdir -p "$D"
# пароль в userlist экранируется по правилам PgBouncer (двойная кавычка удваивается)
esc_pw=$(printf '%s' "$DB_PASSWORD" | sed 's/"/""/g')
printf '"%s" "%s"\n' "$DB_USER" "$esc_pw" > "$D/userlist.txt"
cat > "$D/pgbouncer.ini" <<CONF
[databases]
${DB_NAME} = host=${DB_HOST} port=${DB_PORT} dbname=${DB_NAME}

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
unix_socket_dir =
auth_type = scram-sha-256
auth_file = $D/userlist.txt
pool_mode = ${PGB_POOL_MODE}
max_client_conn = ${PGB_MAX_CLIENT_CONN}
default_pool_size = ${PGB_DEFAULT_POOL_SIZE}
min_pool_size = ${PGB_MIN_POOL_SIZE}
reserve_pool_size = 10
server_idle_timeout = 300
ignore_startup_parameters = extra_float_digits,statement_timeout
admin_users =
stats_users =
log_connections = 0
log_disconnections = 0
CONF
exec pgbouncer "$D/pgbouncer.ini"
