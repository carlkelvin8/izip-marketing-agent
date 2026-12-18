/** Short messages after an action. A small store, so any component can show one without a provider. */
export type Toast = {
  id: number;
  message: string;
  tone: "good" | "bad";
  href?: string;
  linkText?: string;
};

const STAY_MS = 5_000;
const MOST = 3;

let toasts: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const emit = () => listeners.forEach((listen) => listen());

export const listToasts = () => toasts;

export function subscribeToasts(listen: () => void) {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}

export function dismissToast(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (!toasts.some((t) => t.id === id)) return;
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

/** Errors stay until closed, because they ask for something to be done. */
export function showToast(message: string, options: Partial<Omit<Toast, "id" | "message">> = {}) {
  const toast: Toast = { id: next++, message, tone: "good", ...options };
  const kept = [...toasts, toast];
  kept.slice(0, -MOST).forEach((old) => {
    clearTimeout(timers.get(old.id));
    timers.delete(old.id);
  });
  toasts = kept.slice(-MOST);
  if (toast.tone !== "bad")
    timers.set(
      toast.id,
      setTimeout(() => dismissToast(toast.id), STAY_MS),
    );
  emit();
  return toast.id;
}

export function clearToasts() {
  timers.forEach(clearTimeout);
  timers.clear();
  toasts = [];
  emit();
}
