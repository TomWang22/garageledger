# GarageLedger local operator targets.
# Isolated personal stack only: UI 5191 · API 8791 · Postgres 5556.
# Never 5545 (retired Compose) or 5544 (Auction ETL).

.PHONY: boot status backup restore test test-integration hooks v2 v2-status v2-stop

boot:
	./scripts/gl-boot.sh wake

status:
	./scripts/gl-boot.sh status

backup:
	./scripts/gl-backup-postgres.sh

# Destructive. Requires BACKUP=/path/to/pg-5556-<ts> and GL_RESTORE_CONFIRM=restore-5556
restore:
	@test -n "$(BACKUP)" || { echo "Usage: make restore BACKUP=/path/to/pg-5556-<ts>"; exit 2; }
	./scripts/gl-restore-postgres.sh "$(BACKUP)"

test:
	npm test

test-integration:
	npm run test:integration

hooks:
	@mkdir -p "$$(git rev-parse --git-common-dir)/hooks"
	cp scripts/githooks/commit-msg "$$(git rev-parse --git-common-dir)/hooks/commit-msg"
	chmod +x "$$(git rev-parse --git-common-dir)/hooks/commit-msg"
	@echo "Installed commit-msg hook that strips cursoragent co-author trailers."

v2:
	./scripts/gl-v2-origin.sh ensure

v2-status:
	./scripts/gl-v2-origin.sh status

v2-stop:
	./scripts/gl-v2-origin.sh stop
