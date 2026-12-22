#!/bin/bash
# Rango – taklit (mock) Supabase ile tarayıcı senaryoları (7 Aralık 2026 ve sonrası özellikler).
# Gerçek sunucuya, PayTR'ye, Google'a veya Apple'a bağlanmaz; tüm Supabase istekleri Playwright ile yanıtlanır.
#
# Gerekenler: Node 20+, Playwright ve Chromium (bir kere: `npm i -g playwright && npx playwright install chromium`).
# Kullanım (proje klasöründe): bash tests/e2e/run_all.sh
# Ekran görüntüleri tests/e2e/shots/ altına yazılır (depoya eklenmez).
set -u
DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$DIR/../.." && pwd)
PORT=${E2E_PORT:-5199}
export E2E_PORT=$PORT
mkdir -p "$DIR/shots"

# Geliştirme sunucusu: sahte Supabase adresi ve anahtarı ile (gerçek projeye istek gitmez).
(cd "$ROOT" && VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_dummykey123 \
  npx vite --port $PORT --strictPort >"$DIR/shots/vite.log" 2>&1) &
VITE_PID=$!
# The vite process is a grandchild (subshell → npx → node): also free the port, so no server is left behind.
trap 'pkill -P $VITE_PID 2>/dev/null; kill $VITE_PID 2>/dev/null; fuser -k $PORT/tcp >/dev/null 2>&1' EXIT
for _ in $(seq 1 60); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 1; done

# Playwright genel (global) kuruluysa da bulunsun.
export NODE_PATH="${NODE_PATH:-}:$(npm root -g)"
rc=0
for s in s1_campaign_booking s1b_variants s2_search_bulk s3_chat s4_social s5_skin s6_works s7_scroll s8_cart s9_education s10_cards_home s11_search s12_business_page s13_home_sectors s14_owner s15_neighborhood s16_push; do
  echo "== $s"
  timeout 180 node "$DIR/$s.cjs" 2>&1 | grep -v "^\s*'\|^\s*at \|Warning: React" || true
  [ "${PIPESTATUS[0]}" = 0 ] || rc=1
done
echo "exit=$rc"
exit $rc
