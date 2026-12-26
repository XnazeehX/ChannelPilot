import type { UploadMetadata } from "../types";
import { expandTitle, parseTags } from "./format";

export type MetadataErrors = Partial<Record<"title" | "description" | "tags" | "publishAt" | "caption" | "category" | "language", string>>;

interface ValidateOptions {
  /** Template mode allows the {filename} placeholder in the title. */
  template: boolean;
  /** File name used to expand the title for the length preview. */
  sampleFileName?: string | null;
}

export function titleLengthInfo(meta: UploadMetadata, sampleFileName?: string | null): { used: number; preview: string } {
  if (!sampleFileName) return { used: meta.title.length, preview: meta.title };
  const preview = expandTitle(meta.title, sampleFileName);
  return { used: preview.length, preview };
}

export function validateMetadata(meta: UploadMetadata, options: ValidateOptions): MetadataErrors {
  const errors: MetadataErrors = {};
  const rawTitle = meta.title.trim();
  const hasPlaceholder = rawTitle.includes("{filename}");

  if (!rawTitle) {
    errors.title = options.template ? "Add a title or keep {filename}." : "Add a title for this video.";
  } else if (options.template) {
    if (rawTitle.length > 100) errors.title = "Title template must be 100 characters or fewer.";
    const leftover = rawTitle.replaceAll("{filename}", "");
    if (leftover.includes("{") || leftover.includes("}")) errors.title = "Only the {filename} placeholder is supported in titles.";
  } else {
    if (rawTitle.length > 100) errors.title = "Title must be 100 characters or fewer.";
    if (hasPlaceholder) errors.title = "Remove the {filename} placeholder for existing videos.";
  }
  if (!errors.title && (rawTitle.includes("<") || rawTitle.includes(">")) && !rawTitle.includes("{filename}")) {
    errors.title = "Title can't contain < or >.";
  }
  if (!errors.title && options.template) {
    const preview = expandTitle(rawTitle, options.sampleFileName ?? "a-typical-file-name");
    if (preview.includes("<") || preview.includes(">")) errors.title = "Title can't contain < or >.";
  }

  if (meta.description.length > 5000) errors.description = "Description must be 5,000 characters or fewer.";
  else if (meta.description.includes("<") || meta.description.includes(">")) errors.description = "Description can't contain < or >.";

  const tags = meta.tags;
  if (tags.some((tag) => tag.length > 100)) errors.tags = "Each tag must be 100 characters or fewer.";
  else {
    const used = tags.reduce((sum, tag) => sum + tag.length + 3, 0);
    if (used > 500) errors.tags = `Tags use ${used} of 500 characters (comma separators count). Remove a few.`;
  }

  if (!/^\d+$/.test(meta.categoryId)) errors.category = "Choose a category.";

  if (meta.privacy === "scheduled") {
    if (!meta.publishAt) errors.publishAt = "Pick the date and time this video should go public.";
    else if (Number.isNaN(new Date(meta.publishAt).getTime())) errors.publishAt = "That date and time isn't valid.";
    else if (new Date(meta.publishAt).getTime() <= Date.now() + 60_000) errors.publishAt = "Schedule at least a minute into the future.";
  }

  const codePattern = /^[A-Za-z0-9_-]{1,35}$/;
  if (meta.defaultLanguage && !codePattern.test(meta.defaultLanguage)) errors.language = "Language code should look like 'en' or 'pt-BR'.";
  if (meta.defaultAudioLanguage && !codePattern.test(meta.defaultAudioLanguage)) errors.language = "Audio language code should look like 'en' or 'pt-BR'.";
  if (meta.captionFile) {
    if (!meta.captionLanguage) errors.caption = "Choose the language of the subtitle file.";
    else if (!codePattern.test(meta.captionLanguage)) errors.caption = "Caption language should look like 'en' or 'pt-BR'.";
    if ((meta.captionName?.length ?? 0) > 150) errors.caption = "Caption track name must be 150 characters or fewer.";
  }

  return errors;
}

export function firstError(errors: MetadataErrors): string | null {
  const values = Object.values(errors).filter(Boolean) as string[];
  return values.length > 0 ? values[0] : null;
}

export { parseTags };
