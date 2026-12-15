#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/warehouse_query_agent}"
SERVICE_NAME="warehouse-agent"
PORT="${PORT:-8011}"
PUBLIC_IP="${PUBLIC_IP:-127.0.0.1}"

echo "==> [1/6] Installing system packages (PostgreSQL, curl, python3-pip)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq postgresql postgresql-contrib curl ca-certificates tar python3-pip >/dev/null
systemctl enable --now postgresql

echo "==> [2/6] Ensuring PostgreSQL role and database (warehouse_agent)..."
su - postgres -c "psql -v ON_ERROR_STOP=1" <<'SQL'
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'warehouse_agent') THEN
        CREATE ROLE warehouse_agent LOGIN PASSWORD 'warehouse_demo';
    ELSE
        ALTER ROLE warehouse_agent WITH LOGIN PASSWORD 'warehouse_demo';
    END IF;
END
$$;
SQL
if ! su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='warehouse_agent'\"" | grep -q 1; then
    su - postgres -c "createdb -O warehouse_agent warehouse_agent"
fi

echo "==> [3/6] Installing uv (Tsinghua PyPI) & Python 3.12 (Alibaba npmmirror)..."
export PATH="$HOME/.local/bin:/root/.local/bin:/usr/local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
    pip3 install --quiet -i https://pypi.tuna.tsinghua.edu.cn/simple uv
fi

cd "$APP_DIR/backend"
export UV_PYTHON_INSTALL_MIRROR="https://registry.npmmirror.com/-/binary/python-build-standalone"
uv sync --frozen --python 3.12

echo "==> [4/6] Configuring server .env and initializing warehouse database..."
if [ ! -f "$APP_DIR/.env" ]; then
    cp "$APP_DIR/.env.example" "$APP_DIR/.env"
fi
sed -i 's|127\.0\.0\.1:5442|127.0.0.1:5432|g' "$APP_DIR/.env"
if ! grep -q '^BACKEND_CORS_ORIGINS=' "$APP_DIR/.env"; then
    echo "BACKEND_CORS_ORIGINS=http://${PUBLIC_IP}:${PORT},http://127.0.0.1:${PORT}" >> "$APP_DIR/.env"
fi

"$APP_DIR/backend/.venv/bin/python" -m db.initialize

echo "==> [5/6] Installing systemd service (${SERVICE_NAME} on 0.0.0.0:${PORT})..."
cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=Warehouse Query Agent (FastAPI + Built React Frontend)
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
WorkingDirectory=${APP_DIR}/backend
EnvironmentFile=${APP_DIR}/.env
ExecStart=${APP_DIR}/backend/.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

echo "==> [6/6] Checking local firewall and verifying health..."
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow "${PORT}/tcp" >/dev/null || true
fi

for i in $(seq 1 15); do
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
        break
    fi
    sleep 1
done
curl -fsS "http://127.0.0.1:${PORT}/api/health"
echo ""
curl -fsS "http://127.0.0.1:${PORT}/api/metadata/overview"
echo ""
echo "==> Deployment complete! Open: http://${PUBLIC_IP}:${PORT}/"
