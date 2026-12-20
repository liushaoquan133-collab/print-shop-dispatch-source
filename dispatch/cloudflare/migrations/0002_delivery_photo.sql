-- 0002_delivery_photo.sql —— 送达凭证照片
ALTER TABLE orders ADD COLUMN delivery_photo TEXT;
ALTER TABLE orders ADD COLUMN delivery_photo_at TEXT;
