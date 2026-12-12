require('dotenv').config();
const { Pool } = require('pg');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
  });
  try {
    const result = await pool.query(`
      WITH reminder_targets AS (
        SELECT k.id AS access_key_id,
               k.customer_phone AS phone,
               latest.id AS payment_order_id,\n               DATE(k.expires_at) AS expiry_date,
               CASE
                 WHEN DATE(k.expires_at) = CURRENT_DATE + 7 THEN '7_days'
                 WHEN DATE(k.expires_at) = CURRENT_DATE + 3 THEN '3_days'
                 WHEN DATE(k.expires_at) = CURRENT_DATE + 1 THEN '1_day'
                 WHEN DATE(k.expires_at) = CURRENT_DATE THEN 'expiry_day'
                 WHEN DATE(k.expires_at) + COALESCE(ps.grace_days,1) = CURRENT_DATE THEN 'grace_ending'
               END AS reminder_code
        FROM access_keys k
        LEFT JOIN payment_settings ps ON ps.id=1
        LEFT JOIN LATERAL (
          SELECT id FROM payment_orders
          WHERE access_key_id=k.id AND status='approved'
          ORDER BY reviewed_at DESC NULLS LAST LIMIT 1
        ) latest ON TRUE
        WHERE k.status='active'
          AND k.expires_at IS NOT NULL
          AND k.customer_phone IS NOT NULL
          AND (
            DATE(k.expires_at) IN (CURRENT_DATE + 7,CURRENT_DATE + 3,CURRENT_DATE + 1,CURRENT_DATE)
            OR DATE(k.expires_at) + COALESCE(ps.grace_days,1) = CURRENT_DATE
          )
      )
      INSERT INTO payment_notification_queue(access_key_id,payment_order_id,phone,expiry_date,reminder_code)
      SELECT access_key_id,payment_order_id,phone,expiry_date,reminder_code
      FROM reminder_targets WHERE reminder_code IS NOT NULL
      ON CONFLICT(access_key_id,expiry_date,reminder_code,phone) DO NOTHING
      RETURNING id,access_key_id,reminder_code
    `);
    console.log('Queued expiry reminders:', result.rowCount);
    console.log('Delivery is not enabled yet; queued reminders require an approved messaging provider integration.');
  } finally {
    await pool.end();
  }
}
main().catch(error => { console.error(error); process.exit(1); });
