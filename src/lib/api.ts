import { invoke } from "@tauri-apps/api/core";
import { mockInvoke } from "./mock";

/** True inside the packaged Tauri desktop app, false in a normal browser preview. */
export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const demoMode = !isDesktop;

export async function command<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (isDesktop) {
    return invoke<T>(name, args);
  }
  return mockInvoke<T>(name, args ?? {});
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message);
  }
  return "Something went wrong. Please try again.";
}

/** Extracts the human-readable message from errors thrown by Tauri commands. */
export function describeError(error: unknown): { title: string; detail: string } {
  const raw = errorMessage(error);
  const firstLineBreak = raw.indexOf("\n");
  if (firstLineBreak > 0) {
    return { title: raw.slice(0, firstLineBreak), detail: raw.slice(firstLineBreak + 1) };
  }
  if (raw.length > 110) {
    return { title: "That didn't work", detail: raw };
  }
  return { title: raw, detail: "" };
}
