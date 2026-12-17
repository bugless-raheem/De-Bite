ALTER TABLE "menu_items"
ADD COLUMN IF NOT EXISTS "deleted" boolean NOT NULL DEFAULT false;