# Частые команды. Нужен Docker Compose v2.24+.
COMPOSE = docker compose
TLS = -f docker-compose.yml -f docker-compose.tls.yml

.PHONY: up up-tls down logs ps admin-create admin-promote backup-now backups restore test-backend

up:            ## запуск без HTTPS (за вашим прокси или для проверки)
	$(COMPOSE) up -d --build

up-tls:        ## запуск с HTTPS (Traefik + Let's Encrypt)
	$(COMPOSE) $(TLS) up -d --build

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200 backend frontend

ps:
	$(COMPOSE) ps

admin-create:  ## make admin-create EMAIL=admin@example.kz
	$(COMPOSE) exec backend node dist/cli/admin.js create --email $(EMAIL)

admin-promote: ## make admin-promote EMAIL=user@example.kz
	$(COMPOSE) exec backend node dist/cli/admin.js promote --email $(EMAIL)

backup-now:    ## внеплановая резервная копия
	$(COMPOSE) exec backup /usr/local/bin/backup.sh now

backups:       ## список копий
	$(COMPOSE) exec backup ls -lh /backups

restore:       ## make restore FILE=eesim-20261102-210000.dump  (ОСТОРОЖНО: заменяет данные)
	$(COMPOSE) stop backend
	$(COMPOSE) exec backup sh -c 'pg_restore --clean --if-exists --no-owner -d "$$PGDATABASE" /backups/$(FILE)'
	$(COMPOSE) start backend

test-backend:  ## тесты на настоящих PostgreSQL и Redis (TEST_DATABASE_URL, TEST_REDIS_URL)
	cd backend && npm ci && npm test
