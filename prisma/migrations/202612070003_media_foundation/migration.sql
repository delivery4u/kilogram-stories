CREATE TYPE "StoryMediaProvider" AS ENUM ('CLOUDFLARE_IMAGES','CLOUDFLARE_STREAM');
ALTER TABLE "StoryMedia" ADD COLUMN "provider" "StoryMediaProvider",
ADD COLUMN "providerAssetId" TEXT,
ADD COLUMN "uploadExpiresAt" TIMESTAMP(3),
ADD COLUMN "verifiedAt" TIMESTAMP(3),
ADD COLUMN "declaredBytes" INTEGER,
ADD COLUMN "declaredMimeType" TEXT,
ADD COLUMN "durationSeconds" DOUBLE PRECISION;
CREATE UNIQUE INDEX "StoryMedia_provider_providerAssetId_key" ON "StoryMedia"("provider","providerAssetId");
CREATE INDEX "StoryMedia_status_uploadExpiresAt_idx" ON "StoryMedia"("status","uploadExpiresAt");
ALTER TABLE "StoryMedia" ADD CONSTRAINT "media_provider_kind" CHECK ("provider" IS NULL OR ("provider" = 'CLOUDFLARE_IMAGES' AND "kind" = 'IMAGE') OR ("provider" = 'CLOUDFLARE_STREAM' AND "kind" = 'VIDEO'));
ALTER TABLE "StoryMedia" ADD CONSTRAINT "media_provider_asset_pair" CHECK (("provider" IS NULL) = ("providerAssetId" IS NULL));
