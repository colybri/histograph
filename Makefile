.DEFAULT_GOAL := help
COMPOSE := docker compose

.PHONY: help up dev down restart status logs psql admin arrange migrate seed relief backup restore test reset

help: ## Show the available commands
	@awk 'BEGIN {FS = ":.*## "} /^[a-z]+:.*## / {printf "  make %-9s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.env:
	@cp .env.example .env
	@echo "Created .env from .env.example"

up: .env ## Start everything and wait until it is ready
	@$(COMPOSE) up --detach --build --wait --remove-orphans
	@$(MAKE) --no-print-directory status

dev: up ## Start everything and reload the code as you edit it
	@$(COMPOSE) watch --no-up

down: .env ## Stop everything and keep the data
	@$(COMPOSE) down --remove-orphans

restart: .env ## Stop and start again
	@$(MAKE) --no-print-directory down
	@$(MAKE) --no-print-directory up

status: .env ## Show the services and their ports
	@$(COMPOSE) ps --format "table {{.Service}}\t{{.Status}}\t{{.Ports}}"

logs: .env ## Follow the logs; choose one service with s=db
	@$(COMPOSE) logs --follow --tail=100 $(s)

psql: .env ## Open a database console
	@$(COMPOSE) exec db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

admin: .env ## Add an administrator of the panel, with email= and name=
	@test -n "$(email)" || { echo "Usage: make admin email=you@example.org name=You"; exit 1; }
	@$(COMPOSE) exec -T api node apps/api/src/add-admin.ts "$(email)" "$(name)"

arrange: .env ## Publish what was decided about the imported states, with email= of an administrator
	@test -n "$(email)" || { echo "Usage: make arrange email=you@example.org"; exit 1; }
	@$(COMPOSE) exec -T api node apps/api/src/arrange.ts "$(email)"

migrate: .env ## Apply the pending database migrations
	@$(COMPOSE) run --rm --build migrate

seed: .env ## Load the historical data, only once, and publish the map
	@$(COMPOSE) run --rm --build seed

relief: .env ## Publish the relief up to zoom=6, or another one up to 8
	@RELIEF_ZOOM=$(or $(zoom),6) $(COMPOSE) run --rm --build relief

backup: .env ## Copy the database to the file storage
	@$(COMPOSE) run --rm --build backup backup.sh

restore: .env ## Restore the latest copy into a new database, named with to=
	@test -n "$(to)" || { echo "Usage: make restore to=new_database [copy=file.dump]"; exit 1; }
	@$(COMPOSE) run --rm --build backup restore.sh $(to) $(copy)

test: .env ## Check that the services really work
	@$(COMPOSE) exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -qAt -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < docker/db/check.sql
	@$(COMPOSE) exec -T storage sh -s < docker/storage/check.sh
	@$(COMPOSE) exec -T admin node - < docker/apps/check.mjs
	@$(COMPOSE) run --rm --build backup check.sh

reset: .env ## Delete the local data, after asking
	@printf "This deletes the local database and files. Type yes to continue: "; \
	read answer; \
	if [ "$$answer" = "yes" ]; then $(COMPOSE) down --volumes --remove-orphans; else echo "Nothing was deleted"; exit 1; fi
