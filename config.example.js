// 複製呢個檔案做 config.js，再填入你自己嘅值（睇 README）。
// anon key 同 VAPID public key 本身係公開嘅，安全靠 Supabase RLS，唔好將 service_role key 放喺度。
window.OUR_JOURNEY_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseAnonKey: 'YOUR-ANON-PUBLIC-KEY',
  vapidPublicKey: 'YOUR-VAPID-PUBLIC-KEY',
};
