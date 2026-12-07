export type StoredStatus = 'DRAFT' | 'PUBLISHED' | 'WITHDRAWN' | 'ARCHIVED';
export const locales = ['pl','en','ar','ru'] as const;
export type Locale = typeof locales[number];
export function isLocale(value: unknown): value is Locale { return typeof value === 'string' && (locales as readonly string[]).includes(value); }
export function effectiveStatus(story: {status: StoredStatus; publishAt: Date | null; expiresAt: Date | null}, now: Date) {
  if (story.status !== 'PUBLISHED') return story.status;
  if (!story.publishAt || !story.expiresAt || story.expiresAt <= now) return 'EXPIRED';
  return story.publishAt > now ? 'SCHEDULED' : 'PUBLISHED';
}
export function publicationWindow(now: Date, publishAt = now, hours = 24) {
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(publishAt.getTime()) || publishAt < now || !Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('Invalid publication window');
  const expiresAt = new Date(publishAt.getTime() + hours * 3600000);
  if (!Number.isFinite(expiresAt.getTime())) throw new Error('Invalid expiry');
  return {publishAt, expiresAt};
}
