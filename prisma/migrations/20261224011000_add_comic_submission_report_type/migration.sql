-- Strictly additive migration: add COMIC_SUBMISSION to ReportType enum
ALTER TYPE "ReportType" ADD VALUE IF NOT EXISTS 'COMIC_SUBMISSION';
