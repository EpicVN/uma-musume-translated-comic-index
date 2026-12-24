-- Additive-only V2 migration: Multi-part Threads, Hybrid Auto-Series, and Moderation Report Types

-- 1. Create SeriesStatus enum (if not exists)
DO $$ BEGIN
  CREATE TYPE "SeriesStatus" AS ENUM ('ONGOING', 'COMPLETED', 'ONESHOT_COLLECTION');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 2. Extend ReportType enum (additive)
ALTER TYPE "ReportType" ADD VALUE IF NOT EXISTS 'SERIES_SUGGESTION';
ALTER TYPE "ReportType" ADD VALUE IF NOT EXISTS 'MERGE_THREAD';

-- 3. Extend Series table (additive)
ALTER TABLE "Series"
  ADD COLUMN IF NOT EXISTS "jpTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "coverUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceKey" TEXT,
  ADD COLUMN IF NOT EXISTS "status" "SeriesStatus" NOT NULL DEFAULT 'ONGOING',
  ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "matchPatterns" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "artistId" TEXT;

-- 4. Extend OriginalPost table (additive)
ALTER TABLE "OriginalPost"
  ADD COLUMN IF NOT EXISTS "conversationId" TEXT,
  ADD COLUMN IF NOT EXISTS "inReplyToTweetId" TEXT,
  ADD COLUMN IF NOT EXISTS "quotedTweetId" TEXT,
  ADD COLUMN IF NOT EXISTS "parentPostId" TEXT,
  ADD COLUMN IF NOT EXISTS "partNumber" INTEGER,
  ADD COLUMN IF NOT EXISTS "seriesOrder" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "chapterLabel" TEXT;

-- 5. Extend TranslatedPost table (additive)
ALTER TABLE "TranslatedPost"
  ADD COLUMN IF NOT EXISTS "conversationId" TEXT,
  ADD COLUMN IF NOT EXISTS "inReplyToTweetId" TEXT,
  ADD COLUMN IF NOT EXISTS "parentPostId" TEXT,
  ADD COLUMN IF NOT EXISTS "partNumber" INTEGER;

-- 6. Foreign keys (safe if re-run)
DO $$ BEGIN
  ALTER TABLE "Series"
    ADD CONSTRAINT "Series_artistId_fkey"
    FOREIGN KEY ("artistId") REFERENCES "Creator"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "OriginalPost"
    ADD CONSTRAINT "OriginalPost_parentPostId_fkey"
    FOREIGN KEY ("parentPostId") REFERENCES "OriginalPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "TranslatedPost"
    ADD CONSTRAINT "TranslatedPost_parentPostId_fkey"
    FOREIGN KEY ("parentPostId") REFERENCES "TranslatedPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 7. Additive Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "Series_sourceKey_key" ON "Series"("sourceKey");
CREATE INDEX IF NOT EXISTS "Series_artistId_idx" ON "Series"("artistId");
CREATE INDEX IF NOT EXISTS "Series_updatedAt_idx" ON "Series"("updatedAt" DESC);
CREATE INDEX IF NOT EXISTS "Series_isVerified_idx" ON "Series"("isVerified");

CREATE INDEX IF NOT EXISTS "OriginalPost_seriesId_seriesOrder_idx" ON "OriginalPost"("seriesId", "seriesOrder");
CREATE INDEX IF NOT EXISTS "OriginalPost_parentPostId_idx" ON "OriginalPost"("parentPostId");
CREATE INDEX IF NOT EXISTS "OriginalPost_conversationId_idx" ON "OriginalPost"("conversationId");
CREATE INDEX IF NOT EXISTS "OriginalPost_inReplyToTweetId_idx" ON "OriginalPost"("inReplyToTweetId");
CREATE INDEX IF NOT EXISTS "OriginalPost_quotedTweetId_idx" ON "OriginalPost"("quotedTweetId");

CREATE INDEX IF NOT EXISTS "TranslatedPost_parentPostId_partNumber_idx" ON "TranslatedPost"("parentPostId", "partNumber");
CREATE INDEX IF NOT EXISTS "TranslatedPost_parentPostId_postedAt_idx" ON "TranslatedPost"("parentPostId", "postedAt" DESC);
CREATE INDEX IF NOT EXISTS "TranslatedPost_conversationId_idx" ON "TranslatedPost"("conversationId");
CREATE INDEX IF NOT EXISTS "TranslatedPost_inReplyToTweetId_idx" ON "TranslatedPost"("inReplyToTweetId");
