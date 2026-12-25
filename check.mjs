// چک تبلیغات کارسود + ارسال پیام روبیکا
// در GitHub Actions (حالت عادی یا حالت حلقه‌ای LOOP_MINUTES) اجرا می‌شود
import fs from 'node:fs';

const STATE_PATH = 'state.json';
const KARSOOD_TOKEN = process.env.KARSOOD_TOKEN || '';
const RUBIKA_TOKEN = process.env.RUBIKA_TOKEN || '';
const RUBIKA_CHAT_ID = process.env.RUBIKA_CHAT_ID || '';

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (s) => fs.writeFileSync(STATE_PATH, JSON.stringify(s));

async function getJson(url, opts) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`پاسخ نامعتبر از ${url}: HTTP ${res.status}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} از ${url}: ${text.slice(0, 200)}`);
  return json;
}

async function sendRubika(text) {
  const r = await fetch(`https://botapi.rubika.ir/v3/${RUBIKA_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: RUBIKA_CHAT_ID, text }),
  });
  const rt = await r.text();
  console.log('Rubika send status:', r.status, rt.slice(0, 200));
  try {
    const j = JSON.parse(rt);
    return r.ok && !!j && j.status === 'OK';
  } catch {
    return false;
  }
}

async function checkOnce() {
  const state = readState();
  const prev = Number(state.lastAvailable || 0);

  const headers = {
    Authorization: `Bearer ${KARSOOD_TOKEN}`,
    Accept: 'application/json',
  };

  const c = await getJson('https://adminapi.karsood.ir/api/Commission/UserCommission', { headers });
  if (!c || c.isSuccess !== true) {
    console.log('Karsood API not ok:', JSON.stringify(c).slice(0, 200));
    return;
  }
  const cd = c.data || {};
  const available = (cd.allCommission || 0) - (cd.visitCommission || 0);
  const income = cd.lockAndUseableComission || 0;
  console.log(`[${new Date().toISOString()}] available=${available} prev=${prev} income=${income}`);

  if (available > 0 && available > prev) {
    let adName = '';
    try {
      const a = await getJson('https://adminapi.karsood.ir/api/Advertisement/ShowAdv/', { headers });
      adName = (a && a.data && a.data.name) || '';
    } catch {}
    const text =
      'اوکی! تبلیغ جدید برای کلیک اومد ✅\n' +
      `تعداد تبلیغات موجود: ${available}\n` +
      (adName ? `تبلیغ: ${adName}\n` : '') +
      `درآمد قابل استفاده: ${income} تومان\n` +
      'لینک: https://karsood.ir/adv/show-adv';

    const ok = await sendRubika(text);
    if (!ok) {
      console.error('ارسال پیام روبیکا ناموفق بود؛ state ذخیره نشد');
      return;
    }
    writeState({ lastAvailable: available, adName, notifiedAt: new Date().toISOString() });
    console.log('Notification sent, state saved');
  } else if (available <= 0) {
    if (prev !== 0) {
      writeState({ lastAvailable: 0 });
      console.log('State reset to 0');
    } else if (!fs.existsSync(STATE_PATH)) {
      writeState({ lastAvailable: 0 });
    } else {
      console.log('Nothing to notify');
    }
  } else {
    console.log('Nothing to notify');
  }
}

async function main() {
  if (process.env.TEST_NOTIFY === 'true') {
    const ok = await sendRubika('تست از سرور گیتهاب ✅\nزمانبند فعاله و از این به بعد پیام تبلیغ جدید همینجا میاد.');
    if (!ok) process.exit(1);
    return;
  }

  const loopMinutes = Number(process.env.LOOP_MINUTES || 0);
  if (loopMinutes > 0) {
    const endAt = Date.now() + loopMinutes * 60 * 1000;
    while (true) {
      const started = Date.now();
      try {
        await checkOnce();
      } catch (e) {
        console.error('check error:', e && e.message ? e.message : String(e));
      }
      const remaining = endAt - Date.now();
      if (remaining <= 5000) break;
      const elapsed = Date.now() - started;
      const sleepMs = Math.min(Math.max(1000, 5 * 60 * 1000 - elapsed), remaining);
      await new Promise((r) => setTimeout(r, sleepMs));
      if (Date.now() >= endAt) break;
    }
    console.log('Loop finished');
    return;
  }

  await checkOnce();
}

main().catch((e) => {
  console.error('ERROR:', e && e.stack ? e.stack : String(e));
  process.exit(1);
});
