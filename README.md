# Our Journey — 小謙與小亂嘅秘密空間

兩個人專屬嘅 PWA：聊天（連小奶奶天竺鼠 sticker、相片儲存後刪雲端原圖）、
共用日曆（一齊／我／佢）、家務任務積分換獎勵、設定（自己名同相、共同背景、通知）。

架構：**GitHub Pages 靜態 PWA + Supabase**（Postgres、Auth、Storage、Realtime、Edge Function Web Push）。
兩個人用，免費額度足夠，預計 HK$0。

```
index.html / css/ / js/     前端（無 build step，純靜態）
manifest.webmanifest, sw.js PWA + push 接收
config.example.js           設定範本（複製做 config.js）
supabase/schema.sql         資料表、RLS、storage buckets、預設紀念日/獎勵
supabase/functions/send-push/  Web Push Edge Function
.github/workflows/pages.yml GitHub Pages 自動部署
```

---

## 第一步：開 Supabase 專案

1. 去 [supabase.com](https://supabase.com) 登入 → **New project**。
2. 名填 `our-journey`，揀一個近香港嘅 region（例如 Singapore），set 一個 database password（記低，唔使俾任何人）。
3. 等專案起好（約 1–2 分鐘）。
4. 左邊 **Project Settings → API**，記低：
   - **Project URL**（`https://xxxx.supabase.co`）
   - **anon public key**（公開用嘅，安全靠 RLS）
   - ⚠️ **service_role key 千祈唔好**放入前端或者 commit 去 GitHub。

## 第二步：行 schema SQL

1. 左邊 **SQL Editor → New query**。
2. 將 `supabase/schema.sql` 成份貼入去 → **Run**。
   - 會起好所有資料表、RLS policies（只限兩位成員）、三個 private storage buckets
     （`avatars`、`backgrounds`、`chat-photos`）、Realtime。
3. 再開一個 query，起你哋個 couple 同加入兩個電郵（改返真電郵）：

```sql
insert into public.couples default values returning id;
-- 記低上面回傳嘅 id，貼落下面兩行
insert into public.allowed_emails (email, slot, default_username, couple_id) values
  ('小謙嘅電郵@example.com', 'a', '小謙', '<couple id>'),
  ('小亂嘅電郵@example.com', 'b', '小亂', '<couple id>');
```

只有呢兩個電郵登入到 app；其他人就算註冊咗都會俾 `claim_profile()` 拒絕。
第一次登入會自動預設：相識紀念日（2022-05-21）、結婚紀念日（2026-09-05），
兩個都係一齊、全日、每年重複、早一日提醒，仲有四個預設家務獎勵。

## 第三步：Auth 設定

1. 左邊 **Authentication → Providers → Email**：確保 Email provider 開咗。
2. **Authentication → URL Configuration**：
   - **Site URL** 填你之後 GitHub Pages 嘅網址，例如 `https://<github用戶名>.github.io/our-journey/`
   - **Redirect URLs** 加同一條網址（magic link 要用）。
3. 登入方式二揀一，app 兩個都支援：
   - **Magic link**：填電郵，撳連結登入，唔使記密碼（推薦）。
   - **密碼**：第一次撳「建立帳戶」，之後用密碼登入。
4. 登入一次之後 session 會記住喺手機，之後開 app 自動登入，唔使揀身份。

## 第四步：VAPID keys（push 通知用）

喺自己電腦行（要裝 Node.js）：

```bash
npx web-push generate-vapid-keys
```

會俾一對 public / private key。Public key 放前端 config，private key 只放 Supabase secrets。

## 第五步：部署 Edge Function（send-push）

裝 [Supabase CLI](https://supabase.com/docs/guides/cli) 之後，喺呢個資料夾行：

```bash
supabase login
supabase link --project-ref <你專案嘅 ref，喺 Project Settings 度睇>
supabase secrets set \
  VAPID_PUBLIC_KEY=<public key> \
  VAPID_PRIVATE_KEY=<private key> \
  VAPID_SUBJECT=mailto:<你嘅電郵> \
  CRON_SECRET=<自己諗一串亂碼，用嚟保護提醒排程>
supabase functions deploy send-push
```

## 第六步：填 config.js

```bash
cp config.example.js config.js
```

填入 Project URL、anon public key、VAPID public key。
本機試行：`python3 -m http.server 8000`，開 `http://localhost:8000`。

## 第七步：部署去 GitHub Pages

1. 喺 GitHub 開新 repo（例如 `our-journey`），將呢個資料夾 push 上去。
   - `config.js` 已喺 `.gitignore`，唔會 commit；部署時由 workflow 用 secrets 生成。
2. Repo **Settings → Secrets and variables → Actions** 加三個 secrets：
   `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`VAPID_PUBLIC_KEY`。
3. Repo **Settings → Pages → Build and deployment → Source** 揀 **GitHub Actions**。
4. Push 去 `main` 之後，`.github/workflows/pages.yml` 會自動部署，
   網址係 `https://<github用戶名>.github.io/our-journey/`。
5. 記得返去第三步，將呢個網址填入 Supabase Auth 嘅 Site URL / Redirect URLs。

> 備註：GitHub Pages 免費版 repo 要 public 先用到（程式碼公開，
> 但你哋嘅訊息同相喺 Supabase，有登入 + RLS 保護，唔喺 repo 入面）。

## 第八步：iPhone 安裝 + 開通知（兩部機都要做）

1. 用 **Safari** 開 GitHub Pages 網址（iOS 16.4 或以上）。
2. 撳底部分享掣 → **加到主畫面**。
3. **由主畫面圖示**開 app（唔好用 Safari 分頁，咁先收 push）。
4. 用自己電郵登入（magic link 或密碼）。
5. 去 **設定 → 通知 → 開啟通知**，允許通知。
6. 對方部機重複 1–5，用佢自己電郵登入。

之後邊個 send 訊息、發佈/確認家務、兌換獎勵，對方都會收到 push，
感覺同 WhatsApp 通知差唔多（專注模式一樣會靜音）。

## 可選：紀念日/活動提醒排程

活動嘅「提醒」要靠排程定時叫 Edge Function。喺 Supabase SQL Editor 行
（要用 `pg_cron` + `pg_net` extension，Dashboard → Database → Extensions 開）：

```sql
select cron.schedule(
  'our-journey-reminders',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://<project ref>.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<你 set 嘅 CRON_SECRET>'
    ),
    body := '{"type":"reminders"}'::jsonb
  );
  $$
);
```

咁相識/結婚紀念日每年早一日就會 push 提醒兩個人。

## 相片儲存策略（慳 1 GB）

- 聊天相：原圖上載去 `chat-photos` 做中轉，對方撳「儲存落我手機」
  （iPhone 會彈分享表，揀「儲存影像」入相簿）之後，app 自動刪雲端原圖，
  聊天記錄只留細縮圖。
- 頭像同背景相會壓縮先上載，長期留喺雲端，佔好少位。
- 原圖記得自己手機/相簿備份，app 唔係唯一副本。

## 注意事項

- Supabase 免費專案如果大約一星期完全冇人用會暫停，要入 Dashboard 撳返醒佢；
  你哋日日用就唔會。
- 免費版冇自動備份；重要日子已經寫死喺 schema 預設入面，
  其他資料可以定期喺 Dashboard → Database 匯出。
- 改用戶名/照片只改到自己嗰份（RLS + trigger 雙重把關），背景相雙方都改得。
- 家務要對方確認先入分，獎勵要對方兌現，自己確認唔到自己。
