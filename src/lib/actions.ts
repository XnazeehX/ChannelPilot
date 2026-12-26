import type { PageKey, PickedFile, StateView, ToastMessage } from "../types";

export interface ActionOptions<T> {
  /** Toast shown after the command succeeds. */
  success?: string | ((result: T) => string);
  /** Set to false to suppress error toasts (the caller shows the error inline). */
  toastErrors?: boolean;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

export interface AppActions {
  state: StateView;
  invoke: <T = unknown>(command: string, args?: Record<string, unknown>, options?: ActionOptions<T>) => Promise<T | undefined>;
  notify: (kind: ToastMessage["kind"], title: string, detail?: string) => void;
  /** Re-reads persisted state without showing a toast (used after commands that return other data). */
  refreshState: () => Promise<void>;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  openExternal: (url: string) => void;
  navigate: (page: PageKey) => void;
  selectChannel: (channelId: string, page?: PageKey) => void;
  pickFiles: () => Promise<PickedFile[]>;
  pickFile: (kind: "thumbnail" | "captions") => Promise<string | null>;
  /** A channel ID that currently exists in state, falling back to the first channel. */
  fallbackChannelId: string | null;
  connecting: boolean;
  connectGoogle: () => Promise<StateView | undefined>;
}
