-- Additive migration: Enable Mobile Wallet payment (01287556215) in payment_config
-- Does NOT alter or drop the payments table; fully safe for production D1 databases.

-- Repair any row inserted by an earlier revision with double-escaped quotes
UPDATE site_settings
SET value_json = replace(value_json, '\\"', '\"')
WHERE key = 'payment_config'
  AND value_json IS NOT NULL
  AND json_valid(value_json) = 0;

UPDATE site_settings
SET value_json = json_set(
      CASE WHEN json_valid(value_json) THEN value_json ELSE '{}' END,
      '$.walletEnabled', COALESCE(json_extract(CASE WHEN json_valid(value_json) THEN value_json ELSE '{}' END, '$.walletEnabled'), json('true')),
      '$.walletNumber', COALESCE(NULLIF(json_extract(CASE WHEN json_valid(value_json) THEN value_json ELSE '{}' END, '$.walletNumber'), ''), '01287556215'),
      '$.walletInstructionsAr', COALESCE(NULLIF(json_extract(CASE WHEN json_valid(value_json) THEN value_json ELSE '{}' END, '$.walletInstructionsAr'), ''), 'قم بتحويل إجمالي المبلغ إلى المحفظة الإلكترونية رقم 01287556215 (فودافون كاش / أورانج / اتصالات / WE) ثم اضغط "تم التحويل".'),
      '$.walletInstructionsEn', COALESCE(NULLIF(json_extract(CASE WHEN json_valid(value_json) THEN value_json ELSE '{}' END, '$.walletInstructionsEn'), ''), 'Transfer the exact EGP total to mobile wallet 01287556215 (Vodafone Cash / Orange / Etisalat / WE) and confirm "Transferred".')
    ),
    updated_at = datetime('now')
WHERE key = 'payment_config';

INSERT OR IGNORE INTO site_settings (key, value_json)
VALUES (
  'payment_config',
  '{"codEnabled":true,"bankTransferEnabled":true,"walletEnabled":true,"walletNumber":"01287556215","walletInstructionsAr":"قم بتحويل إجمالي المبلغ إلى المحفظة الإلكترونية رقم 01287556215 (فودافون كاش / أورانج / اتصالات / WE) ثم اضغط \"تم التحويل\".","walletInstructionsEn":"Transfer the exact EGP total to mobile wallet 01287556215 (Vodafone Cash / Orange / Etisalat / WE) and confirm \"Transferred\"."}'
);
