import { z } from 'zod';
import { getJobNameError } from './job-name';
import { getExclusionsError, normalizeExclusions, MAX_EXCLUSIONS, type ExclusionKind } from './exclusions';

const absolutePathRegex = /^[a-zA-Z]:\\|^\\\\[^\\]|^\//;

const safePath = z.string().min(1).max(1024).refine(
  (val) => absolutePathRegex.test(val),
  { message: 'Path must be absolute' }
).refine(
  (val) => !val.includes('..'),
  { message: 'Path must not contain parent directory traversal (..)' }
);

export const CreateLocationSchema = z.object({
  name: z.string().min(1).max(255).trim(),
  path: safePath,
});

export const UpdateLocationSchema = z.object({
  name: z.string().min(1).max(255).trim().optional(),
  path: safePath.optional(),
  isActive: z.boolean().optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
);

const frequencyValueSchema = z.object({
  hours: z.number().int().min(1).max(8760).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  day: z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  expression: z.string().max(100).optional(),
}).nullable();

// Trim first, so the checks see the name that will be stored
const jobName = z.string().trim().max(255).superRefine((value, ctx) => {
  const message = getJobNameError(value);
  if (message) ctx.addIssue({ code: 'custom', message });
});

// 0 keeps none; up to 10 years
const keepRemovedDays = z.number().int().min(0).max(3650);

// Checked here without the source folder; the handlers also check full paths are inside it
const exclusionList = (kind: ExclusionKind) =>
  z.array(z.string().max(1024)).max(MAX_EXCLUSIONS).transform(normalizeExclusions).superRefine((list, ctx) => {
    const message = getExclusionsError(kind === 'folder' ? { folders: list } : { files: list });
    if (message) ctx.addIssue({ code: 'custom', message });
  });

export const CreateBackupJobSchema = z.object({
  name: jobName,
  sourcePath: safePath,
  sourceType: z.enum(['folder', 'file']),
  frequencyType: z.enum(['manual', 'interval', 'daily', 'weekly', 'monthly', 'cron']),
  frequencyValue: frequencyValueSchema,
  locationIds: z.array(z.string().uuid()).min(1),
  keepRemovedDays: keepRemovedDays.optional(),
  excludeFolders: exclusionList('folder').optional(),
  excludeFiles: exclusionList('file').optional(),
});

export const UpdateBackupJobSchema = z.object({
  name: jobName.optional(),
  frequencyType: z.enum(['manual', 'interval', 'daily', 'weekly', 'monthly', 'cron']).optional(),
  frequencyValue: frequencyValueSchema.optional(),
  locationIds: z.array(z.string().uuid()).min(1).optional(),
  isActive: z.boolean().optional(),
  keepRemovedDays: keepRemovedDays.optional(),
  excludeFolders: exclusionList('folder').optional(),
  excludeFiles: exclusionList('file').optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
);

export const UuidSchema = z.string().uuid();

export const SourceBrowseSchema = z.enum(['folder', 'file']);

export const AppSettingsSchema = z.object({
  closeToTray: z.boolean().optional(),
  startOnBoot: z.boolean().optional(),
  logRetentionDays: z.number().int().min(1).max(365).optional(),
  autoUpdate: z.boolean().optional(),
  notifyOnFailure: z.boolean().optional(),
});
