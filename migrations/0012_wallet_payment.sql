-- Additive migration: Enable Mobile Wallet payment (01287556215) in payment_config
-- Does NOT alter or drop the payments table; fully safe for production D1 databases.

UPDATE site_settings
SET value_json = json_set(
      COALESCE(NULLIF(value_json, ''), '{}'),
      '$.walletEnabled', COALESCE(json_extract(value_json, '$.walletEnabled'), json('true')),
      '$.walletNumber', COALESCE(NULLIF(json_extract(value_json, '$.walletNumber'), ''), '01287556215'),
      '$.walletInstructionsAr', COALESCE(NULLIF(json_extract(value_json, '$.walletInstructionsAr'), ''), 'قم بتحويل إجمالي المبلغ إلى المحفظة الإلكترونية رقم 01287556215 (فودافون كاش / أورانج / اتصالات / WE) ثم اضغط "تم التحويل".'),
      '$.walletInstructionsEn', COALESCE(NULLIF(json_extract(value_json, '$.walletInstructionsEn'), ''), 'Transfer the exact EGP total to mobile wallet 01287556215 (Vodafone Cash / Orange / Etisalat / WE) and confirm "Transferred".')
    ),
    updated_at = datetime('now')
WHERE key = 'payment_config';

INSERT OR IGNORE INTO site_settings (key, value_json)
VALUES (
  'payment_config',
  '{"codEnabled":true,"bankTransferEnabled":true,"walletEnabled":true,"walletNumber":"01287556215","walletInstructionsAr":"قم بتحويل إجمالي المبلغ إلى المحفظة الإلكترونية رقم 01287556215 (فودافون كاش / أورانج / اتصالات / WE) ثم اضغط \\"تم التحويل\\".","walletInstructionsEn":"Transfer the exact EGP total to mobile wallet 01287556215 (Vodafone Cash / Orange / Etisalat / WE) and confirm \\"Transferred\\"."}'
);
