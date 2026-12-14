ALTER TABLE "StoryMedia" ADD COLUMN "width" INTEGER, ADD COLUMN "height" INTEGER;
ALTER TABLE "StoryMedia" ADD CONSTRAINT "StoryMedia_dimensions_check" CHECK (
  ("width" IS NULL AND "height" IS NULL) OR
  ("width" IS NOT NULL AND "height" IS NOT NULL AND "width" BETWEEN 1 AND 32768 AND "height" BETWEEN 1 AND 32768)
);
