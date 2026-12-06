// Edge Function: send-push
// Sprozi jo Database Webhook ob vsakem INSERT v tabelo "alerts".
// Vsem shranjenim napravam (push_subscriptions) poslje Web Push obvestilo.
// Potrebni secrets (Edge Functions -> send-push -> Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_CONTACT_EMAIL
// SUPABASE_URL in SUPABASE_SERVICE_ROLE_KEY sta vedno ze na voljo samodejno.

import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_CONTACT_EMAIL = Deno.env.get("VAPID_CONTACT_EMAIL") || "mailto:sesko.tomi1@gmail.com";

webpush.setVapidDetails(VAPID_CONTACT_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

async function deleteSubscription(endpoint: string) {
  await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`, {
    method: "DELETE",
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
}

Deno.serve(async (req) => {
  const payload = await req.json().catch(() => ({}));
  const record = payload.record || {};
  const title = "STK Adria";
  const body = record.message || "Novo opozorilo v aplikaciji.";
  // Če je podan user_id, gre obvestilo samo tej osebi (npr. opomnik tistemu,
  // ki je prevzel nalogo); brez user_id gre vsem, kot prej.
  const userFilter = record.user_id ? `&user_id=eq.${encodeURIComponent(record.user_id)}` : "";

  const subsRes = await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth${userFilter}`, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  const subs: { endpoint: string; p256dh: string; auth: string }[] = await subsRes.json();

  const results = await Promise.allSettled(
    subs.map((s) =>
      webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url: "./" })
      )
    )
  );

  await Promise.all(
    results.map((r, i) => {
      if (r.status === "rejected" && [404, 410].includes(r.reason?.statusCode)) {
        return deleteSubscription(subs[i].endpoint);
      }
    })
  );

  return new Response(JSON.stringify({ sent: subs.length }), {
    headers: { "Content-Type": "application/json" },
  });
});
