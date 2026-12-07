-- Additive enum extension; preserve all existing Stories records.
ALTER TYPE "StoryTargetKind" ADD VALUE IF NOT EXISTS 'MANAGED';
